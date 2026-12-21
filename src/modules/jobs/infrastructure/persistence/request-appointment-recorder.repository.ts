import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  RequestAppointmentRecorderPort,
  RequestAppointmentOutcome,
  RequestAppointmentRefusal,
} from '../../application/ports/record-request-appointment.port'

const stop = (outcome: RequestAppointmentRefusal) =>
  new Stop<RequestAppointmentOutcome>({ outcome } as RequestAppointmentOutcome)
// $1 all, $2 department, $3 assigned, $4 caller's principal, $5 acting as the owning customer.
const REACH = `(CASE WHEN $5::boolean THEN r.owner=(select id from customer where actor=$4)
 ELSE ($1::boolean OR r.creator=$4
 OR exists(select 1 from job c where c.request=r.id AND c.coordinator=(select id from staff where actor=$4))
 OR exists(select 1 from task t
 left join job j on j.id=t.job left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where r.id IN (t.request,j.request,jw.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4))))) END)`
const OPEN = ['submitted', 'review', 'fees', 'held', 'confirmed']

export class RequestAppointmentRecorderRepository implements RequestAppointmentRecorderPort {
  constructor(private readonly db: DataSource) {}
  record(i: Parameters<RequestAppointmentRecorderPort['record']>[0]) {
    const scope = 'post_requests_id_appointments',
      v = i.value
    return stopping<RequestAppointmentOutcome>(this.db, async (m) => {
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
      const live = await m.query(
        `select 1 from appointment where request=$1 AND state IN ('requested','confirmed','rescheduled') limit 1`,
        [r.id],
      )
      if (live.length > 0) throw stop('exists')
      const id = randomUUID()
      await m.query(
        `insert into appointment(id,request,method,requested,location,capacity,state)
 values($1,$2,$3,$4,$5,'pending','requested')`,
        [id, r.id, v.method, v.requested, v.location],
      )
      // The log keeps no address.
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'appointment_request','appointment',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.principal,
          id,
          JSON.stringify({ request: r.id, method: v.method, by: i.byCustomer ? 'customer' : 'staff' }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'requested',
        correlation: i.correlation,
        related: [r.id],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
