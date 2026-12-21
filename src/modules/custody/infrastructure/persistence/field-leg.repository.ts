import type { DataSource } from 'typeorm'
import type { FieldLegPort } from '../../application/ports/field-leg.port'

const T = (c: string) => `to_char(l.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`

export class FieldLegRepository implements FieldLegPort {
  constructor(private readonly db: DataSource) {}
  list(p: Parameters<FieldLegPort['list']>[0], self: string) {
    // $1 is the caller's principal. A leg is theirs when they are on the crew of the dispatch it belongs to.
    return this.db.query(
      `select l.id,l.job,l.kind,l.mode,l.origin,l.destination,${T('planned')} planned,l.state,${T('updated_at')} mark
 from leg l join dispatch d on d.id=l.dispatch
 where (select id from staff where actor=$1) IN (d.engineer,d.technician,d.driver)
 AND ($2::timestamptz IS NULL OR l.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (l.updated_at,l.id)>($3,$4::uuid))
 ORDER BY l.updated_at,l.id LIMIT $5`,
      [self, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
  }
}
