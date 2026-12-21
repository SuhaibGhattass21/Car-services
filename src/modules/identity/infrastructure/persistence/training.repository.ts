import type { DataSource } from 'typeorm'
import type { TrainingBook } from '../../application/ports/training.port'

const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`

export class PostgresTraining implements TrainingBook {
  constructor(private readonly db: DataSource) {}
  async own(p: Parameters<TrainingBook['own']>[0], self: string) {
    // A verified record past its expiry reads as expired even before any job has stored that state.
    const rows = await this.db.query(
      `select t.id,t.category,t.skill,${T('t.completed')} completed,${T('t.expires')} expires,
 case when t.state='verified' AND t.expires IS NOT NULL AND t.expires<=now() then 'expired' else t.state end state,
 ${T('t.updated_at')} mark
 from training t join staff w ON w.id=t.staff where w.actor=$1
 AND ($2::timestamptz IS NULL OR t.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (t.updated_at,t.id)>($3,$4::uuid))
 ORDER BY t.updated_at,t.id LIMIT $5`,
      [self, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
    for (const r of rows) for (const k of ['completed', 'expires']) if (r[k] === null) delete r[k]
    return rows
  }
}
