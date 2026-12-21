import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type {
  JobTerminationPort,
  TerminateOutcome,
  TerminateRefusal,
} from '../../application/ports/terminate-job.port'

const stop = (outcome: TerminateRefusal) => new Stop<TerminateOutcome>({ outcome } as TerminateOutcome)
// $1 all, $2 department, $3 assigned, $4 caller's principal. Same reach as the job list.
const REACH = `($1::boolean OR j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
 left join work_order w on w.id=t.work
 where (t.job=j.id OR w.job=j.id OR t.request=j.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`

export class JobTerminationRepository implements JobTerminationPort {
  constructor(private readonly db: DataSource) {}
  terminate(i: Parameters<JobTerminationPort['terminate']>[0]) {
    const scope = 'post_jobs_id_terminate'
    return stopping<TerminateOutcome>(this.db, async (m) => {
      const j = (
        await m.query(
          `select j.id,j.version,j.state,j.request from job j where j.id=$5 AND ${REACH} for update of j`,
          [i.reach.all, i.reach.department, i.reach.assigned, i.principal, i.id],
        )
      )[0]
      if (!j) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (j.version !== i.version) throw stop('stale')
      if (!['confirmed', 'active'].includes(j.state)) throw stop('not_terminable')
      // Work that has not finished stops, and stays on record. Finished work is kept.
      await m.query(
        `update work_order set state='cancelled',updated_at=now(),version=version+1
 where job=$1 AND state IN ('pending','authorized','in_progress')`,
        [j.id],
      )
      // Quotes that were still open can no longer be accepted. Approved and accepted ones are left for Finance.
      await m.query(
        `update quotation set state='invalidated',updated_at=now(),version=version+1
 where job=$1 AND state IN ('draft','review','published')`,
        [j.id],
      )
      const [rows] = (await m.query(
        `update job set state='terminated',updated_at=now(),version=version+1 where id=$1 returning version`,
        [j.id],
      )) as [{ version: number }[], number]
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,reason,correlation,occurred)
 values($1,$2,'job_terminate','job',$3,$4,$5,$6,$7,now())`,
        [
          randomUUID(),
          i.principal,
          j.id,
          JSON.stringify({ state: j.state, version: j.version }),
          JSON.stringify({ state: 'terminated' }),
          i.value.reason,
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: j.id,
        version: rows[0].version,
        state: 'terminated',
        correlation: i.correlation,
        related: [j.request],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
