import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  RequestDecidePort,
  DecideRequestOutcome,
  DecideRequestRefusal,
} from '../../application/ports/decide-request.port'

const stop = (outcome: DecideRequestRefusal) =>
  new Stop<DecideRequestOutcome>({ outcome } as DecideRequestOutcome)
// $1 all, $2 department, $3 assigned, $4 caller's principal.
const REACH = `($1::boolean OR r.creator=$4
 OR exists(select 1 from job c where c.request=r.id AND c.coordinator=(select id from staff where actor=$4))
 OR exists(select 1 from task t
 left join job j on j.id=t.job left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where r.id IN (t.request,j.request,jw.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`

export class RequestDecideRepository implements RequestDecidePort {
  constructor(private readonly db: DataSource) {}
  decide(i: Parameters<RequestDecidePort['decide']>[0]) {
    const scope = 'post_requests_id_decide'
    return stopping<DecideRequestOutcome>(this.db, async (m) => {
      const r = (
        await m.query(
          `select r.id,r.version,r.state from request r where r.id=$5 AND ${REACH} for update of r`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, i.request],
        )
      )[0]
      if (!r) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (r.version !== i.version) throw stop('stale')
      if (r.state !== 'review') throw stop('wrong_state')
      const state = i.value.decision === 'accept' ? 'fees' : 'declined'
      const next = r.version + 1
      await m.query(`update request set state=$2,version=$3,updated_at=now() where id=$1`, [
        r.id,
        state,
        next,
      ])
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred)
 values($1,$2,'request_decide','request',$3,$4,$5,$6,$7,now())`,
        [
          randomUUID(),
          i.principal,
          r.id,
          JSON.stringify({ state: r.state }),
          JSON.stringify({ state, decision: i.value.decision }),
          i.value.reason ?? null,
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: r.id,
        version: next,
        state,
        correlation: i.correlation,
        related: [],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
