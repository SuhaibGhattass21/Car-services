import type { DataSource } from 'typeorm'
import type { MyJobPort } from '../../application/ports/my-job.port'

export class MyJobRepository implements MyJobPort {
  constructor(private readonly db: DataSource) {}
  async list(p: Parameters<MyJobPort['list']>[0], principal: string) {
    const rows = await this.db.query(
      `select j.id,j.ref,j.vehicle,
 to_char(j.closed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') closed_at,
 to_char(j.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') mark
 from job j
 where j.owner=(select c.id from customer c join principal x on x.id=c.actor where x.id=$1 AND x.state='active')
 AND ($2::timestamptz IS NULL OR j.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (j.updated_at,j.id)>($3,$4::uuid))
 ORDER BY j.updated_at,j.id LIMIT $5`,
      [principal, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
    for (const r of rows) if (r.closed_at === null) delete r.closed_at
    return rows
  }
}
