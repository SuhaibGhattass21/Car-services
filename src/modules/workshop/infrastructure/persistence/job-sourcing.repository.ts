import type { DataSource } from 'typeorm'
import type { JobSourcingPort } from '../../application/ports/job-sourcing.port'
import type { WorkshopReach } from '../../application/ports/diagnosis-read.port'
import { JOB_RULE, reachArgs, T } from './diagnosis-reach.repository'

export class JobSourcingRepository implements JobSourcingPort {
  constructor(private readonly db: DataSource) {}
  async offers(
    job: string,
    p: Parameters<JobSourcingPort['offers']>[1],
    self: string,
    r: WorkshopReach,
  ) {
    const args = reachArgs(r, self)
    const seen = await this.db.query(`select 1 from job j where j.id=$5 AND ${JOB_RULE}`, [...args, job])
    if (!seen.length) return null
    // Offers of the work orders of this job. A cancelled part request no longer needs pricing.
    const rows = await this.db.query(
      `select o.id,o.part,o.provider,o.cost::text cost,o.available::float8 available,${T('o', 'valid_until')} valid_until,
 ${T('o', 'updated_at')} mark
 from supplier_offer o join part_request pr on pr.id=o.part join work_order w on w.id=pr.work
 where w.job=$1 AND pr.state<>'cancelled'
 AND ($2::timestamptz IS NULL OR o.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (o.updated_at,o.id)>($3,$4::uuid))
 ORDER BY o.updated_at,o.id LIMIT $5`,
      [job, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
    return rows.map((x: Record<string, unknown>) => {
      const o: Record<string, unknown> = { ...x, cost: Number(x.cost) }
      if (o.valid_until === null) delete o.valid_until
      return o as never
    })
  }
}
