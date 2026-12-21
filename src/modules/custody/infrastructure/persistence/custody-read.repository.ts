import type { DataSource } from 'typeorm'
import type { CustodyReach, CustodyReadPort } from '../../application/ports/custody-read.port'

const T = (c: string) => `to_char(c.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `c.id,c.version,c.vehicle,c.state,${['opened', 'returned', 'created_at', 'updated_at'].map((k) => `${T(k)} ${k}`).join(',')}`
// $1 all, $2 department, $3 assigned, $4 caller's principal. A custody is reached through the jobs it covers.
const REACH = `exists(select 1 from job j where j.custody=c.id AND ($1::boolean OR j.coordinator=(select id from staff where actor=$4) OR exists(select 1 from task t
 left join work_order w on w.id=t.work
 where (t.job=j.id OR w.job=j.id OR t.request=j.request)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4))))))`
const args = (r: CustodyReach, self: string) => [r.all, r.department, r.assigned, self]
const shape = (r: Record<string, unknown>) => {
  if (r.returned === null) delete r.returned
  return r as never
}

export class CustodyReadRepository implements CustodyReadPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<CustodyReadPort['list']>[0],
    f: Parameters<CustodyReadPort['list']>[1],
    self: string,
    x: CustodyReach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from custody c where ${REACH}
 AND ($5::uuid IS NULL OR c.vehicle=$5) AND ($6::text IS NULL OR c.state=$6)
 AND ($7::timestamptz IS NULL OR c.updated_at>$7)
 AND ($8::timestamptz IS NULL OR (c.updated_at,c.id)>($8,$9::uuid))
 ORDER BY c.updated_at,c.id LIMIT $10`,
      [
        ...args(x, self),
        f.vehicle ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, x: CustodyReach) {
    const row = (
      await this.db.query(`select ${COLS} from custody c where c.id=$5 AND ${REACH}`, [
        ...args(x, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
}
