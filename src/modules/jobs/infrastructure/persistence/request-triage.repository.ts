import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  RequestTriagePort,
  TriageRequestOutcome,
  TriageRequestRefusal,
} from '../../application/ports/triage-request.port'

const stop = (outcome: TriageRequestRefusal) =>
  new Stop<TriageRequestOutcome>({ outcome } as TriageRequestOutcome)
// $1 all, $2 department, $3 assigned, $4 caller's principal.
const REACH = `($1::boolean OR r.creator=$4
 OR exists(select 1 from job c where c.request=r.id AND c.coordinator=(select id from staff where actor=$4))
 OR exists(select 1 from task t
 left join job j on j.id=t.job left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where r.id IN (t.request,j.request,jw.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`
const OPEN = ['submitted', 'review', 'fees', 'held']

export class RequestTriageRepository implements RequestTriagePort {
  constructor(private readonly db: DataSource) {}
  record(i: Parameters<RequestTriagePort['record']>[0]) {
    const scope = 'post_requests_id_triage'
    return stopping<TriageRequestOutcome>(this.db, async (m) => {
      const r = (
        await m.query(
          `select r.id,r.version,r.state,r.hazard from request r where r.id=$5 AND ${REACH} for update of r`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, i.request],
        )
      )[0]
      if (!r) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (r.version !== i.version) throw stop('stale')
      if (!OPEN.includes(r.state)) throw stop('wrong_state')
      const t = (
        await m.query(`select id,version,verification from triage where request=$1 for update`, [r.id])
      )[0]
      if (!t) throw stop('no_triage')
      const v = i.value
      const me = (await m.query(`select id from staff where actor=$1`, [i.principal]))[0]
      if (!me) throw stop('not_found')
      // Only a completed check names who made it. Reopening it clears that.
      const done = v.verification === 'complete'
      await m.query(
        `update triage set verification=$2,notes=$3,verifier=$4,verified_at=${done ? 'now()' : 'NULL'},
 updated_at=now(),version=version+1 where id=$1`,
        [t.id, v.verification, v.notes, done ? me.id : null],
      )
      const next = r.version + 1
      await m.query(`update request set hazard=$2,version=$3,updated_at=now() where id=$1`, [
        r.id,
        v.hazard,
        next,
      ])
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred)
 values($1,$2,'request_triage','request',$3,$4,$5,$6,$7,now())`,
        [
          randomUUID(),
          i.principal,
          r.id,
          JSON.stringify({ verification: t.verification, hazard: r.hazard }),
          JSON.stringify({ verification: v.verification, hazard: v.hazard, triage: t.id }),
          v.notes,
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: t.id,
        version: t.version + 1,
        state: v.verification,
        correlation: i.correlation,
        related: [r.id],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
