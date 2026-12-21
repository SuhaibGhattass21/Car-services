import type { DataSource } from 'typeorm'
import type { OwnershipReach, OwnershipPort } from '../../application/ports/ownership.port'

const T = (c: string) => `to_char(o.${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const COLS = `o.id,o.version,o.customer,o.vehicle,o.verified_by,o.consent,${T('starts')} starts,${T('ends')} ends,${T('declaration')} declaration,${T('created_at')} created_at,${T('updated_at')} updated_at`
// $1 all, $2 department, $3 assigned, $4 caller's principal. Reached through tasks on the vehicle's requests, jobs or work.
const REACH = `($1::boolean OR exists(select 1 from task t
 left join request r on r.id=t.request left join job j on j.id=t.job
 left join work_order w on w.id=t.work left join job jw on jw.id=w.job
 where (r.vehicle=o.vehicle OR j.vehicle=o.vehicle OR jw.vehicle=o.vehicle)
 AND (($2::boolean AND t.department=(select department from staff where actor=$4))
  OR ($3::boolean AND t.owner=(select id from staff where actor=$4)))))`
const args = (r: OwnershipReach, self: string) => [r.all, r.department, r.assigned, self]
const shape = (r: Record<string, unknown>) => {
  for (const k of ['ends', 'verified_by', 'consent']) if (r[k] === null) delete r[k]
  return r as never
}

export class OwnershipRepository implements OwnershipPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<OwnershipPort['list']>[0],
    f: Parameters<OwnershipPort['list']>[1],
    self: string,
    x: OwnershipReach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('updated_at')} mark from ownership o where ${REACH}
 AND ($5::uuid IS NULL OR o.customer=$5) AND ($6::uuid IS NULL OR o.vehicle=$6)
 AND ($7::uuid IS NULL OR o.verified_by=$7) AND ($8::uuid IS NULL OR o.consent=$8)
 AND ($9::timestamptz IS NULL OR o.updated_at>$9)
 AND ($10::timestamptz IS NULL OR (o.updated_at,o.id)>($10,$11::uuid))
 ORDER BY o.updated_at,o.id LIMIT $12`,
      [
        ...args(x, self),
        f.customer ?? null,
        f.vehicle ?? null,
        f.verified_by ?? null,
        f.consent ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, x: OwnershipReach) {
    const row = (
      await this.db.query(`select ${COLS} from ownership o where o.id=$5 AND ${REACH}`, [
        ...args(x, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
}
