import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  RequestCancelPort,
  CancelRequestOutcome,
  CancelRequestRefusal,
} from '../../application/ports/cancel-request.port'

const stop = (outcome: CancelRequestRefusal) =>
  new Stop<CancelRequestOutcome>({ outcome } as CancelRequestOutcome)
// $1 all, $2 department, $3 assigned, $4 caller's principal, $5 acting as the owning customer.
const REACH = `(CASE WHEN $5::boolean THEN r.owner=(select id from customer where actor=$4)
 ELSE ($1::boolean OR r.creator=$4
 OR exists(select 1 from job c where c.request=r.id AND c.coordinator=(select id from staff where actor=$4))
 OR exists(select 1 from task t
 left join job j on j.id=t.job left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where r.id IN (t.request,j.request,jw.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4))))) END)`
// transitions.tsv allows cancelling from these. A confirmed request has a job, which is terminated.
const OPEN = ['submitted', 'review', 'fees', 'held']

export class RequestCancelRepository implements RequestCancelPort {
  constructor(private readonly db: DataSource) {}
  cancel(i: Parameters<RequestCancelPort['cancel']>[0]) {
    const scope = 'post_requests_id_cancel'
    return stopping<CancelRequestOutcome>(this.db, async (m) => {
      const r = (
        await m.query(
          `select r.id,r.version,r.state from request r where r.id=$6 AND ${REACH} for update of r`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, i.byCustomer, i.request],
        )
      )[0]
      if (!r) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (r.version !== i.version) throw stop('stale')
      if (!OPEN.includes(r.state)) throw stop('request_closed')
      // Once any job exists, work may have started. Termination reviews settlement.
      if ((await m.query(`select 1 from job where request=$1 limit 1`, [r.id])).length > 0)
        throw stop('job_exists')
      const next = r.version + 1
      await m.query(`update request set state='cancelled',version=$2,updated_at=now() where id=$1`, [
        r.id,
        next,
      ])
      // A visit that was asked for or planned no longer happens.
      await m.query(
        `update appointment set state='cancelled',version=version+1,updated_at=now()
 where request=$1 AND state IN ('requested','confirmed','rescheduled')`,
        [r.id],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred)
 values($1,$2,'request_cancel','request',$3,$4,$5,$6,$7,now())`,
        [
          randomUUID(),
          i.principal,
          r.id,
          JSON.stringify({ state: r.state }),
          JSON.stringify({ state: 'cancelled', by: i.byCustomer ? 'customer' : 'staff' }),
          i.value.reason,
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: r.id,
        version: next,
        state: 'cancelled',
        correlation: i.correlation,
        related: [],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
