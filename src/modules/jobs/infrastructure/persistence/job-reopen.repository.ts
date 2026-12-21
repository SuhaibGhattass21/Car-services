import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  JobReopenPort,
  ReopenOutcome,
  ReopenRefusal,
} from '../../application/ports/reopen-job.port'

const stop = (outcome: ReopenRefusal) => new Stop<ReopenOutcome>({ outcome } as ReopenOutcome)
// $1 all, $2 department, $3 assigned, $4 caller's principal. Same reach as the job list.
const REACH = `($1::boolean OR j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
 left join work_order w on w.id=t.work
 where (t.job=j.id OR w.job=j.id OR t.request=j.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`

export class JobReopenRepository implements JobReopenPort {
  constructor(private readonly db: DataSource) {}
  reopen(i: Parameters<JobReopenPort['reopen']>[0]) {
    const scope = 'post_jobs_id_reopen'
    return stopping<ReopenOutcome>(this.db, async (m) => {
      const j = (
        await m.query(
          `select j.id,j.state,j.version,j.request,j.closed_at from job j where j.id=$5 AND ${REACH} for update of j`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, i.job],
        )
      )[0]
      if (!j) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (j.state !== 'closed') throw stop('not_closed')
      const e = (
        await m.query(`select * from exception_record where id=$1 for update`, [i.exception])
      )[0]
      if (!e) throw stop('exception_missing')
      if (e.target_type !== 'job' || e.target !== j.id || e.action !== 'reopen')
        throw stop('exception_mismatch')
      if (e.state !== 'applied') throw stop('exception_not_applied')
      // An authorization is good for one reopening.
      const used = await m.query(
        `select 1 from audit_event where action='job_reopen' AND after_data->>'exception'=$1`,
        [e.id],
      )
      if (used.length > 0) throw stop('exception_used')
      if (e.revision !== j.version) throw stop('stale_revision')
      const [rows] = (await m.query(
        `update job set state='active',closed_at=NULL,updated_at=now(),version=version+1 where id=$1 returning version`,
        [j.id],
      )) as [{ version: number }[], number]
      // The closing snapshot is kept: the survey and callback window stay as they were.
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred)
 values($1,$2,'job_reopen','job',$3,$4,$5,$6,$7,now())`,
        [
          randomUUID(),
          i.principal,
          j.id,
          JSON.stringify({ state: 'closed', closed_at: j.closed_at, version: j.version }),
          JSON.stringify({ state: 'active', exception: e.id }),
          e.reason,
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: j.id,
        version: rows[0].version,
        state: 'active',
        correlation: i.correlation,
        related: [e.id],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
