import type { DataSource } from 'typeorm'
import type { Reach } from '../../application/ports/qc.port'
import type { ReleaseCheckPort } from '../../application/ports/release-check.port'
import type { ReleaseFacts } from '../../domain/rules/release-check.rules'
import { JOB_RULE, reachArgs } from './qc-reach.repository'

/** Live jobs are those not yet closed or ended. */
const LIVE = `j.state IN ('confirmed','active','ready','released')`

type Runner = { query: (sql: string, params: unknown[]) => Promise<any[]> }
/** What stands in the way of one job: open work, holds, money, and the latest inspection of each finished work. */
export async function jobFacts(db: Runner, job: string): Promise<ReleaseFacts['jobs'][number]> {
  const j = (
    await db.query(
      `select j.id,
 exists(select 1 from work_order w where w.job=j.id AND w.state NOT IN ('completed','cancelled')) work_open,
 exists(select 1 from job_hold h where h.job=j.id AND h.cleared IS NULL) hold_open,
 (exists(select 1 from invoice v where v.job=j.id AND v.state IN ('draft','issued'))
  OR exists(select 1 from payment p where p.job=j.id AND p.state='pending')) balance_open
 from job j where j.id=$1`,
      [job],
    )
  )[0]
  const works = await db.query(
    `select l.id report,l.result,coalesce(l.critical,false) critical,
 coalesce(e.state='accepted',false) excused,coalesce(e.state='pending',false) pending
 from work_order w
 left join lateral (select id,result,critical from qc_report where work=w.id order by created_at desc,id desc limit 1) l on true
 left join release_exception e on e.report=l.id
 where w.job=$1 AND w.state='completed'`,
    [job],
  )
  return { ...j, works }
}

export class ReleaseCheckRepository implements ReleaseCheckPort {
  constructor(private readonly db: DataSource) {}
  async facts(id: string, self: string, r: Reach): Promise<ReleaseFacts | null> {
    const args = reachArgs(r, self)
    const c = (
      await this.db.query(
        `select c.id,c.state from custody c where c.id=$5
 AND exists(select 1 from job j where j.custody=c.id AND ${JOB_RULE})`,
        [...args, id],
      )
    )[0]
    if (!c) return null
    const jobs = await this.db.query(
      `select j.id from job j where j.custody=$1 AND ${LIVE} order by j.id`,
      [c.id],
    )
    const out: ReleaseFacts = { custody: c.state, jobs: [] }
    for (const j of jobs as { id: string }[]) out.jobs.push(await jobFacts(this.db, j.id))
    return out
  }
}
