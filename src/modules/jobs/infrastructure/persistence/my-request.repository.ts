import type { DataSource } from 'typeorm'
import type { MyRequestPort } from '../../application/ports/my-request.port'

export class MyRequestRepository implements MyRequestPort {
  constructor(private readonly db: DataSource) {}
  async list(p: Parameters<MyRequestPort['list']>[0], principal: string) {
    // Only the columns the customer may see. Issue text, staff notes and the vehicle stay out.
    const rows = await this.db.query(
      `select r.id,r.ref,r.priority,r.method,r.state,
 to_char(r.preferred_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') preferred_at,
 to_char(r.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') mark
 from request r
 where r.owner=(select c.id from customer c join principal x on x.id=c.actor where x.id=$1 AND x.state='active')
 AND ($2::timestamptz IS NULL OR r.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (r.updated_at,r.id)>($3,$4::uuid))
 ORDER BY r.updated_at,r.id LIMIT $5`,
      [principal, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
    for (const r of rows) if (r.preferred_at === null) delete r.preferred_at
    return rows
  }
}
