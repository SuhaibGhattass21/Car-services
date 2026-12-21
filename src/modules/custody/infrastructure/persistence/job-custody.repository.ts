import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  JobCustodyOutcome,
  JobCustodyPort,
  JobCustodyRefusal,
} from '../../application/ports/job-custody.port'

const stop = (outcome: JobCustodyRefusal) =>
  new Stop<JobCustodyOutcome>({ outcome } as JobCustodyOutcome)
// $1 all, $2 department, $3 assigned, $4 caller's principal. Job reach, or the crew of a live dispatch for it.
const REACH = `($1::boolean OR j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
 left join work_order w on w.id=t.work
 where (t.job=j.id OR w.job=j.id OR t.request=j.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4))))
 OR ($3::boolean AND exists(select 1 from dispatch d where d.job=j.id AND d.state in ('assigned','accepted','arrived')
   AND (select id from staff where actor=$4) IN (d.engineer,d.technician,d.driver))))`

export class JobCustodyRepository implements JobCustodyPort {
  constructor(private readonly db: DataSource) {}
  attach(i: Parameters<JobCustodyPort['attach']>[0]) {
    const scope = 'post_jobs_id_custody'
    return stopping<JobCustodyOutcome>(this.db, async (m) => {
      const j = (
        await m.query(
          `select j.id,j.version,j.vehicle,j.custody,j.state from job j where j.id=$5 AND ${REACH} for update of j`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, i.job],
        )
      )[0]
      if (!j) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (j.version !== i.version) throw stop('stale')
      if (['closed', 'terminated'].includes(j.state)) throw stop('job_closed')
      if (j.custody) throw stop('custody_exists')
      if (j.vehicle !== i.value.vehicle) throw stop('vehicle_mismatch')
      // A vehicle has one live chain, shared by every job that moves it.
      let c = (
        await m.query(
          `select id,version,state from custody where vehicle=$1 AND state<>'returned' for update`,
          [j.vehicle],
        )
      )[0]
      if (!c) {
        c = { id: randomUUID(), version: 1, state: 'pending' }
        await m.query(`insert into custody(id,vehicle,opened,state) values($1,$2,now(),'pending')`, [
          c.id,
          j.vehicle,
        ])
      }
      await m.query(`update job set custody=$2,version=version+1,updated_at=now() where id=$1`, [
        j.id,
        c.id,
      ])
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,after_data,reason,correlation,occurred)
 values($1,$2,'job_custody','job',$3,$4,null,$5,now())`,
        [
          randomUUID(),
          i.principal,
          j.id,
          JSON.stringify({ custody: c.id, reused: c.version !== 1 || c.state !== 'pending' }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: c.id,
        version: c.version,
        state: c.state,
        correlation: i.correlation,
        related: [j.id],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
