import type { DataSource } from 'typeorm'
import type { ItemsOfRequestPort } from '../../application/ports/items-of-request.port'

const T = (c: string) => `to_char(i.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
// Staff: $2 all, $3 department, $4 assigned, $5 principal. Same reach as reading the request itself.
const STAFF = `($2::boolean OR r.creator=$5
 OR exists(select 1 from job c where c.request=r.id AND c.coordinator=(select id from staff where actor=$5))
 OR exists(select 1 from task t
 left join job j on j.id=t.job left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where r.id IN (t.request,j.request,jw.request)
 AND (($3::boolean AND t.department=(select department from staff where actor=$5))
  OR ($4::boolean AND t.owner=(select id from staff where actor=$5)))))`
// Customer: $5 principal. The owner, or the delegate of a current authorization on this request.
const CUSTOMER = `(r.owner=(select c.id from customer c join principal x on x.id=c.actor where x.id=$5 AND x.state='active')
 OR exists(select 1 from representative p join principal x on x.id=p.delegate
 where p.request=r.id AND p.delegate=$5 AND p.revoked_at IS NULL AND x.state='active'))`

export class ItemsOfRequestRepository implements ItemsOfRequestPort {
  constructor(private readonly db: DataSource) {}
  async list(
    request: string,
    p: Parameters<ItemsOfRequestPort['list']>[1],
    principal: string,
    who: Parameters<ItemsOfRequestPort['list']>[3],
  ) {
    const staff = 'staff' in who ? who.staff : null
    const seen = (
      await this.db.query(
        `select 1 from request r where r.id=$1 AND ($2::boolean OR $3::boolean OR $4::boolean OR true) AND ${staff ? STAFF : CUSTOMER}`,
        [request, staff?.all ?? false, staff?.department ?? false, staff?.assigned ?? false, principal],
      )
    ).length
    if (!seen) return null
    const rows = await this.db.query(
      `select i.id,i.request,i.service,i.form,${T('updated_at')} mark from request_item i where i.request=$1
 AND ($2::timestamptz IS NULL OR i.updated_at>$2)
 AND ($3::timestamptz IS NULL OR (i.updated_at,i.id)>($3,$4::uuid))
 ORDER BY i.updated_at,i.id LIMIT $5`,
      [request, p.updated_after ?? null, p.after?.[0] ?? null, p.after?.[1] ?? null, p.limit],
    )
    for (const r of rows) if (r.form === null) delete r.form
    return rows
  }
}
