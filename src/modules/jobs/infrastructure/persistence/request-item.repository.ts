import type { DataSource } from 'typeorm'
import type { RequestItemReach, RequestItemPort } from '../../application/ports/request-item.port'

const T = (c: string) => `to_char(i.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `i.id,i.version,i.request,i.service,i.detail,i.form,${T('created_at')} created_at,${T('updated_at')} updated_at`
// $1 all, $2 department, $3 assigned, $4 caller's principal. Reached through tasks on the request, its jobs or
// its work orders, or as the coordinator of its job.
const REACH = `($1::boolean OR exists(select 1 from job c where c.request=i.request AND c.coordinator=(select id from staff where actor=$4))
 OR exists(select 1 from task t
 left join job j on j.id=t.job left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where i.request IN (t.request,j.request,jw.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`
const args = (r: RequestItemReach, self: string) => [r.all, r.department, r.assigned, self]
const shape = (r: Record<string, unknown>) => {
  for (const k of ['detail', 'form']) if (r[k] === null) delete r[k]
  return r as never
}

export class RequestItemRepository implements RequestItemPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<RequestItemPort['list']>[0],
    f: Parameters<RequestItemPort['list']>[1],
    self: string,
    x: RequestItemReach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from request_item i where ${REACH}
 AND ($5::uuid IS NULL OR i.request=$5) AND ($6::uuid IS NULL OR i.service=$6) AND ($7::uuid IS NULL OR i.form=$7)
 AND ($8::timestamptz IS NULL OR i.updated_at>$8)
 AND ($9::timestamptz IS NULL OR (i.updated_at,i.id)>($9,$10::uuid))
 ORDER BY i.updated_at,i.id LIMIT $11`,
      [
        ...args(x, self),
        f.request ?? null,
        f.service ?? null,
        f.form ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, x: RequestItemReach) {
    const row = (
      await this.db.query(`select ${COLS} from request_item i where i.id=$5 AND ${REACH}`, [
        ...args(x, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
}
