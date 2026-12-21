import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  JobHoldOpenPort,
  OpenHoldOutcome,
  OpenHoldRefusal,
} from '../../application/ports/open-job-hold.port'

const stop = (outcome: OpenHoldRefusal) => new Stop<OpenHoldOutcome>({ outcome } as OpenHoldOutcome)
// $1 all, $2 department, $3 assigned, $4 caller's principal. Same reach as the job list.
const REACH = `($1::boolean OR j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
 left join work_order w on w.id=t.work
 where (t.job=j.id OR w.job=j.id OR t.request=j.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`

export class JobHoldOpenRepository implements JobHoldOpenPort {
  constructor(private readonly db: DataSource) {}
  open(i: Parameters<JobHoldOpenPort['open']>[0]) {
    const scope = 'post_jobs_id_hold',
      v = i.value
    return stopping<OpenHoldOutcome>(this.db, async (m) => {
      const j = (
        await m.query(
          `select j.id,j.request,j.state,(select department from staff where actor=$4) dept
 from job j where j.id=$5 AND ${REACH} for update of j`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, i.job],
        )
      )[0]
      if (!j || !j.dept) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (['closed', 'terminated'].includes(j.state)) throw stop('job_closed')
      if (v.work) {
        const w = await m.query(
          `select 1 from work_order where id=$1 AND job=$2 AND state NOT IN ('completed','cancelled')`,
          [v.work, j.id],
        )
        if (w.length === 0) throw stop('invalid_work')
      }
      // One open hold per department and scope. Other departments hold independently.
      const dup = await m.query(
        `select 1 from job_hold where job=$1 AND department=$2 AND cleared IS NULL AND work IS NOT DISTINCT FROM $3::uuid`,
        [j.id, j.dept, v.work ?? null],
      )
      if (dup.length > 0) throw stop('hold_exists')
      const id = randomUUID()
      await m.query(
        `insert into job_hold(id,request,job,work,department,reason,next_action,opened) values($1,$2,$3,$4,$5,$6,$7,now())`,
        [id, j.request, j.id, v.work ?? null, j.dept, v.reason, v.next_action],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,correlation,occurred)
 values($1,$2,'job_hold_open','job_hold',$3,$4,now())`,
        [randomUUID(), i.principal, id, i.correlation],
      )
      const receipt: Receipt = {
        id,
        version: 1,
        state: 'open',
        correlation: i.correlation,
        related: [j.id, j.request],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
