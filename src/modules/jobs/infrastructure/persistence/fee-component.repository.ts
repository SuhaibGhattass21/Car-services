import type { DataSource } from 'typeorm'
import type { FeeComponentReach, FeeComponentPort } from '../../application/ports/fee-component.port'

const T = (c: string) => `to_char(c.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `c.id,c.version,c.offer,c.service,c.description,c.amount,${T('created_at')} created_at,${T('updated_at')} updated_at`
// $1 all, $2 department, $3 assigned, $4 caller's principal. Reached through tasks on the offer's request or its jobs.
const REACH = `($1::boolean OR exists(select 1 from fee_offer f
 join task t on true
 left join job j on j.id=t.job left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where f.id=c.offer AND f.request IN (t.request,j.request,jw.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`
const args = (r: FeeComponentReach, self: string) => [r.all, r.department, r.assigned, self]
const shape = (r: Record<string, unknown>) => {
  if (r.service === null) delete r.service
  r.amount = Number(r.amount)
  return r as never
}

export class FeeComponentRepository implements FeeComponentPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<FeeComponentPort['list']>[0],
    f: Parameters<FeeComponentPort['list']>[1],
    self: string,
    x: FeeComponentReach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from fee_component c where ${REACH}
 AND ($5::uuid IS NULL OR c.offer=$5) AND ($6::uuid IS NULL OR c.service=$6)
 AND ($7::timestamptz IS NULL OR c.updated_at>$7)
 AND ($8::timestamptz IS NULL OR (c.updated_at,c.id)>($8,$9::uuid))
 ORDER BY c.updated_at,c.id LIMIT $10`,
      [
        ...args(x, self),
        f.offer ?? null,
        f.service ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, x: FeeComponentReach) {
    const row = (
      await this.db.query(`select ${COLS} from fee_component c where c.id=$5 AND ${REACH}`, [
        ...args(x, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
}
