import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  VerifyContactPort,
  VerifyContactOutcome,
  VerifyContactRefusal,
} from '../../application/ports/verify-contact.port'

const stop = (outcome: VerifyContactRefusal) =>
  new Stop<VerifyContactOutcome>({ outcome } as VerifyContactOutcome)
// $1 all, $2 department, $3 assigned, $4 caller's principal.
const REACH = `($1::boolean OR r.creator=$4
 OR exists(select 1 from job c where c.request=r.id AND c.coordinator=(select id from staff where actor=$4))
 OR exists(select 1 from task t
 left join job j on j.id=t.job left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where r.id IN (t.request,j.request,jw.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`
const OPEN = ['submitted', 'review', 'fees', 'held']

export class ContactVerifyRepository implements VerifyContactPort {
  constructor(private readonly db: DataSource) {}
  verify(i: Parameters<VerifyContactPort['verify']>[0]) {
    const scope = 'post_requests_id_verify_contact'
    return stopping<VerifyContactOutcome>(this.db, async (m) => {
      const r = (
        await m.query(
          `select r.id,r.version,r.state,r.channel,r.priority,r.verification,r.verified_at
 from request r where r.id=$5 AND ${REACH} for update of r`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, i.request],
        )
      )[0]
      if (!r) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (r.version !== i.version) throw stop('stale')
      if (!OPEN.includes(r.state)) throw stop('wrong_state')
      if (r.verified_at !== null && r.verification !== 'pending') throw stop('already_verified')
      if (i.value.method === 'manual') {
        // A person on the phone may vouch only for an emergency taken by the call center.
        if (r.channel !== 'call_center' || r.priority !== 'emergency') throw stop('manual_not_allowed')
      } else {
        // A code can only be vouched for if one was really entered for this request.
        const proven = await m.query(
          `select 1 from challenge where purpose='contact' AND target=$1 AND consumed_at IS NOT NULL limit 1`,
          [r.id],
        )
        if (proven.length === 0) throw stop('otp_not_proven')
      }
      const next = r.version + 1
      await m.query(
        `update request set verified_at=now(),verification=$2,version=$3,updated_at=now() where id=$1`,
        [r.id, i.value.method, next],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred)
 values($1,$2,'request_verify_contact','request',$3,$4,$5,$6,$7,now())`,
        [
          randomUUID(),
          i.principal,
          r.id,
          JSON.stringify({ verification: r.verification }),
          JSON.stringify({ verification: i.value.method }),
          i.value.evidence,
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: r.id,
        version: next,
        state: r.state,
        correlation: i.correlation,
        related: [],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
