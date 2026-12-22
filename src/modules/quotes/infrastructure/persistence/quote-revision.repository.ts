import type { DataSource } from 'typeorm'
import type { QuoteRevisionPort } from '../../application/ports/quote-revision.port'
import { JOB_RULE, reachArgs } from './quote-reach.repository'

export class QuoteRevisionRepository implements QuoteRevisionPort {
  constructor(private readonly db: DataSource) {}
  async list(
    job: string,
    p: Parameters<QuoteRevisionPort['list']>[1],
    self: string,
    r: Parameters<QuoteRevisionPort['list']>[3],
  ) {
    const seen = await this.db.query(`select 1 from job j where j.id=$5 AND ${JOB_RULE}`, [
      ...reachArgs(r, self),
      job,
    ])
    if (!seen.length) return null
    // Every revision of every quotation of the job, in any state. Only the identifying fields leave here.
    return this.db.query(
      `select q.id,q.ref,q.revision,q.kind,q.state,
 to_char(q.expires at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') expires,
 to_char(q.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') mark
 from quotation q where q.job=$1
 AND ($2::timestamptz IS NULL OR q.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (q.updated_at,q.id)>($3,$4::uuid))
 ORDER BY q.updated_at,q.id LIMIT $5`,
      [job, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
  }
}
