import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  JobCloseOutcome,
  JobCloseRefusal,
  JobClosurePort,
} from '../../application/ports/close-job.port'
import { CALLBACK_DAYS } from '../../domain/rules/job-close.rules'

const stop = (outcome: JobCloseRefusal) => new Stop<JobCloseOutcome>({ outcome } as JobCloseOutcome)
// $1 all, $2 department, $3 assigned, $4 caller's principal. Same reach as the job list.
const REACH = `($1::boolean OR j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
 left join work_order w on w.id=t.work
 where (t.job=j.id OR w.job=j.id OR t.request=j.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`

export class JobClosureRepository implements JobClosurePort {
  constructor(private readonly db: DataSource) {}
  close(i: Parameters<JobClosurePort['close']>[0]) {
    const scope = 'post_jobs_id_close'
    return stopping<JobCloseOutcome>(this.db, async (m) => {
      const j = (
        await m.query(
          `select j.id,j.version,j.state,j.custody,j.request from job j where j.id=$5 AND ${REACH} for update of j`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, i.id],
        )
      )[0]
      if (!j) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (j.version !== i.version) throw stop('stale')
      if (j.state !== 'released') throw stop('not_released')
      const open = await m.query(
        `select
 exists(select 1 from work_order where job=$1 AND state NOT IN ('completed','cancelled')) work,
 exists(select 1 from work_order w where w.job=$1 AND w.state='completed' AND NOT exists(
   select 1 from (select result,critical from qc_report where work=w.id order by created_at desc,id desc limit 1) q
   where q.result IN ('pass','conditional') AND NOT q.critical)) qc,
 exists(select 1 from job_hold where job=$1 AND cleared IS NULL) hold,
 (exists(select 1 from invoice where job=$1 AND state IN ('draft','issued'))
  OR exists(select 1 from payment where job=$1 AND state='pending')) balance,
 (select c.state<>'returned' from custody c where c.id=$2) custody`,
        [j.id, j.custody],
      )
      const c = open[0]
      if (c.work) throw stop('open_work')
      if (c.qc) throw stop('qc_pending')
      if (c.hold) throw stop('open_hold')
      if (c.balance) throw stop('open_balance')
      if (j.custody && c.custody) throw stop('custody_open')
      const [rows] = (await m.query(
        `update job set state='closed',closed_at=now(),updated_at=now(),version=version+1 where id=$1 returning version`,
        [j.id],
      )) as [{ version: number }[], number]
      // One feedback invitation per job. A callback window that is already running is kept as it is.
      const survey = randomUUID()
      await m.query(
        `insert into survey(id,job,invited) values($1,$2,now()) on conflict (job) do nothing`,
        [survey, j.id],
      )
      await m.query(
        `insert into callback_window(id,job,begins,ends,trigger) values($1,$2,now(),now()+($3::int*interval '1 day'),'closure')
 on conflict (job) do nothing`,
        [randomUUID(), j.id, CALLBACK_DAYS],
      )
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,correlation,occurred)
 values($1,$2,'job_close','job',$3,$4,now())`,
        [randomUUID(), i.principal, j.id, i.correlation],
      )
      const receipt: Receipt = {
        id: j.id,
        version: rows[0].version,
        state: 'closed',
        correlation: i.correlation,
        related: [j.request],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
