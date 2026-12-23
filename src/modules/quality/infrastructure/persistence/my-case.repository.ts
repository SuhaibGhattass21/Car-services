import type { DataSource } from 'typeorm'
import type { MyCasePort } from '../../application/ports/my-case.port'

const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`

export class MyCaseRepository implements MyCasePort {
  constructor(private readonly db: DataSource) {}
  list(p: Parameters<MyCasePort['list']>[0], principal: string) {
    return this.db.query(
      `select s.id,s.version,s.ref,s.kind,s.state,${T('s.opened')} opened,${T('s.created_at')} created_at,
 ${T('s.updated_at')} updated_at,${T('s.updated_at')} mark
 from support_case s
 where s.customer=(select c.id from customer c join principal x on x.id=c.actor where x.id=$1 AND x.state='active')
 AND ($2::timestamptz IS NULL OR s.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (s.updated_at,s.id)>($3,$4::uuid))
 ORDER BY s.updated_at,s.id LIMIT $5`,
      [principal, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
  }
}
