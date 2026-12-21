import type { DataSource } from 'typeorm'
import type { JobReach } from '../../application/ports/dispatch-create.port'
import type { DispatchReadPort } from '../../application/ports/dispatch-read.port'

const T = (c: string) => `to_char(d.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `d.id,d.version,d.job,d.team,d.district,d.engineer,d.technician,d.driver,d.unit,d.tow_provider,d.origin,d.destination,d.route,d.readiness,d.state,d.reason,
 ${['eta', 'assigned', 'accepted', 'arrived', 'finished', 'created_at', 'updated_at'].map((c) => `${T(c)} ${c}`).join(',')}`
// $1 all, $2 department, $3 assigned, $4 caller's principal. Job reach, or being on the crew.
export const DISPATCH_REACH = `exists(select 1 from job j where j.id=d.job AND ($1::boolean OR j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
 left join work_order w on w.id=t.work
 where (t.job=j.id OR w.job=j.id OR t.request=j.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4))))))
 OR ($3::boolean AND (select id from staff where actor=$4) IN (d.engineer,d.technician,d.driver))`
const args = (r: JobReach, self: string) => [r.all, r.department, r.assigned, self]
const NULLABLE = [
  'engineer',
  'technician',
  'driver',
  'unit',
  'tow_provider',
  'destination',
  'route',
  'eta',
  'accepted',
  'arrived',
  'finished',
  'reason',
]
const shape = (r: Record<string, unknown>) => {
  for (const k of NULLABLE) if (r[k] === null) delete r[k]
  return r as never
}
const FILTERS = ['job', 'team', 'district', 'engineer', 'technician', 'driver', 'unit', 'tow_provider']

export class DispatchReadRepository implements DispatchReadPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<DispatchReadPort['list']>[0],
    f: Parameters<DispatchReadPort['list']>[1],
    self: string,
    x: JobReach,
  ) {
    const cond = FILTERS.map((k, i) => `($${5 + i}::uuid IS NULL OR d.${k}=$${5 + i})`).join(' AND ')
    const n = 5 + FILTERS.length
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from dispatch d where (${DISPATCH_REACH})
 AND ${cond} AND ($${n}::text IS NULL OR d.state=$${n})
 AND ($${n + 1}::timestamptz IS NULL OR d.updated_at>$${n + 1})
 AND ($${n + 2}::timestamptz IS NULL OR (d.updated_at,d.id)>($${n + 2},$${n + 3}::uuid))
 ORDER BY d.updated_at,d.id LIMIT $${n + 4}`,
      [
        ...args(x, self),
        ...FILTERS.map((k) => f[k as keyof typeof f] ?? null),
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, x: JobReach) {
    const row = (
      await this.db.query(`select ${COLS} from dispatch d where d.id=$5 AND (${DISPATCH_REACH})`, [
        ...args(x, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
}
