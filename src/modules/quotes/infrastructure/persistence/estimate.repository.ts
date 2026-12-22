import type { DataSource } from 'typeorm'
import type { EstimatePort } from '../../application/ports/estimate.port'
import { JOB_RULE, reachArgs } from './quote-reach.repository'

export class EstimateRepository implements EstimatePort {
  constructor(private readonly db: DataSource) {}
  async list(
    job: string,
    p: Parameters<EstimatePort['list']>[1],
    self: string,
    r: Parameters<EstimatePort['list']>[3],
  ) {
    const seen = await this.db.query(`select 1 from job j where j.id=$5 AND ${JOB_RULE}`, [
      ...reachArgs(r, self),
      job,
    ])
    if (!seen.length) return null
    // Only validated diagnoses count, and a cancelled work order no longer needs an estimate.
    const rows = await this.db.query(
      `select d.id,d.work,d.labor::text labor,d.state,
 to_char(d.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') mark
 from diagnosis d join work_order w on w.id=d.work
 where w.job=$1 AND d.state='validated' AND w.state<>'cancelled'
 AND ($2::timestamptz IS NULL OR d.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (d.updated_at,d.id)>($3,$4::uuid))
 ORDER BY d.updated_at,d.id LIMIT $5`,
      [job, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
    return rows.map((x: Record<string, unknown>) => ({ ...x, labor: Number(x.labor) }) as never)
  }
}
