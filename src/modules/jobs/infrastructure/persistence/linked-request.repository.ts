import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  LinkedOutcome,
  LinkedRefusal,
  LinkedRequestPort,
} from '../../application/ports/linked-request.port'

const stop = (outcome: LinkedRefusal) => new Stop<LinkedOutcome>({ outcome } as LinkedOutcome)
// $1 all, $2 department, $3 assigned, $4 caller's principal. Same reach as the job list.
const REACH = `($1::boolean OR j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
 left join work_order w on w.id=t.work
 where (t.job=j.id OR w.job=j.id OR t.request=j.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`

export class LinkedRequestRepository implements LinkedRequestPort {
  constructor(private readonly db: DataSource) {}
  create(i: Parameters<LinkedRequestPort['create']>[0]) {
    const scope = 'post_jobs_id_linked',
      v = i.value
    return stopping<LinkedOutcome>(this.db, async (m) => {
      const j = (
        await m.query(
          `select j.id,j.state,j.vehicle,j.owner,j.request,r.guest_phone,r.contact_name,r.verification,r.verified_at,
 r.district,r.address,r.lat,r.lon
 from job j join request r on r.id=j.request where j.id=$5 AND ${REACH} for update of j`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, i.job],
        )
      )[0]
      if (!j) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (['closed', 'terminated'].includes(j.state)) throw stop('job_closed')
      const ok = await m.query(`select id from service where id=any($1) AND active`, [v.service_ids])
      if (ok.length !== v.service_ids.length) throw stop('invalid_service')
      const dup = await m.query(`select 1 from request_item where request=$1 AND service=any($2)`, [
        j.request,
        v.service_ids,
      ])
      if (dup.length > 0) throw stop('duplicate_service')
      // The vehicle, owner and contact carry over. Fees, quotes and invoices start fresh.
      await m.query(
        `insert into request(id,ref,owner,guest_phone,contact_name,verified_at,verification,vehicle,channel,priority,hazard,issue,district,address,lat,lon,method,creator,parent_job,state)
 values($1,$2,$3,$4,$5,$6,$7,$8,'internal','scheduled',false,$9,$10,$11,$12,$13,'undecided',$14,$15,'submitted')`,
        [
          i.id,
          'LK-' + i.id.replace(/-/g, '').slice(0, 12).toUpperCase(),
          j.owner,
          j.guest_phone,
          j.contact_name,
          j.verified_at,
          j.verification,
          j.vehicle,
          v.reason,
          j.district,
          j.address,
          j.lat,
          j.lon,
          i.principal,
          j.id,
        ],
      )
      for (const s of v.service_ids)
        await m.query(`insert into request_item(id,request,service) values($1,$2,$3)`, [
          randomUUID(),
          i.id,
          s,
        ])
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,correlation,occurred)
 values($1,$2,'job_linked_request','request',$3,$4,$5,now())`,
        [
          randomUUID(),
          i.principal,
          i.id,
          JSON.stringify({ job: j.id, services: v.service_ids.length }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: i.id,
        version: 1,
        state: 'submitted',
        correlation: i.correlation,
        related: [j.id],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
