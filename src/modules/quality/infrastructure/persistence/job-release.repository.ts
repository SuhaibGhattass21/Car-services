import { randomUUID } from 'node:crypto'
import type { DataSource } from 'typeorm'
import type { Receipt } from '../../../../shared/receipt'
import { claimKey, saveReceipt, Stop, stopping } from '../../../../shared/idempotency'
import type { JobReleaseOutcome, JobReleasePort } from '../../application/ports/job-release.port'
import { releaseCheckOf } from '../../domain/rules/release-check.rules'
import { JOB_RULE, reachArgs } from './qc-reach.repository'
import { jobFacts } from './release-check.repository'

const stop = (outcome: string) => new Stop<JobReleaseOutcome>({ outcome })

export class JobReleaseRepository implements JobReleasePort {
  constructor(private readonly db: DataSource) {}
  release(i: Parameters<JobReleasePort['release']>[0]) {
    const scope = 'post_jobs_id_release'
    return stopping<JobReleaseOutcome>(this.db, async (m) => {
      const j = (
        await m.query(
          `select j.id,j.version,j.state,j.custody,j.request from job j where j.id=$5 AND ${JOB_RULE} for update of j`,
          [...reachArgs(i.reach, i.principal), i.id],
        )
      )[0]
      if (!j) throw stop('not_found')
      await claimKey<Receipt>(m, scope, i.key, i.requestHash, null)
      if (j.version !== i.version) throw stop('stale')
      if (!['active', 'ready'].includes(j.state)) throw stop('not_releasable')
      if (j.custody) throw stop('custody_job')
      // Work orders are locked with the job so nothing moves between the check and the release.
      await m.query(`select id from work_order where job=$1 for update`, [j.id])
      const facts = await jobFacts(m, j.id)
      const blockers = releaseCheckOf({ custody: 'held', jobs: [facts] }).blockers
      if (blockers.includes('WORK_OPEN')) throw stop('open_work')
      if (facts.works.length === 0) throw stop('no_work')
      if (blockers.some((b) => ['QC_MISSING', 'QC_FAILED', 'EXCEPTION_PENDING'].includes(b)))
        throw stop('qc_pending')
      if (blockers.includes('HOLD_OPEN')) throw stop('open_hold')
      if (blockers.includes('BALANCE_OPEN')) throw stop('open_balance')
      const [rows] = (await m.query(
        `update job set state='released',version=version+1,updated_at=now() where id=$1 returning version`,
        [j.id],
      )) as [{ version: number }[], number]
      await m.query(
        `insert into audit_event(id,actor,action,target_type,target,before_data,after_data,correlation,occurred)
 values($1,$2,'job_release','job',$3,$4,$5,$6,now())`,
        [
          randomUUID(),
          i.principal,
          j.id,
          JSON.stringify({ state: j.state }),
          JSON.stringify({ state: 'released' }),
          i.correlation,
        ],
      )
      const receipt: Receipt = {
        id: j.id,
        version: rows[0].version,
        state: 'released',
        correlation: i.correlation,
        related: [j.request],
      }
      await saveReceipt(m, scope, i.key, receipt)
      return { outcome: 'done', receipt }
    })
  }
}
