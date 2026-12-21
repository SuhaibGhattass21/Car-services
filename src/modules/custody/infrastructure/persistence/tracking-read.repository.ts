import type { DataSource } from 'typeorm'
import type { CustodyReach } from '../../application/ports/custody-read.port'
import type { TrackingReadPort } from '../../application/ports/tracking-read.port'
import { T, TRACKING_REACH } from './handover-reach.repository'

const COLS = `t.id,t.version,t.job,t.vehicle,t.unit,t.device,t.authority,t.state,
 ${['created_at', 'updated_at', 'starts', 'ends'].map((c) => `${T('t', c)} ${c}`).join(',')}`
const REACH = `($1::boolean OR ${TRACKING_REACH})`
/** Optional fields are left out when empty. */
const shape = (r: Record<string, unknown>) => {
  for (const k of Object.keys(r)) if (r[k] === null) delete r[k]
  return r as never
}
// $1 all, $2 department, $3 assigned, $4 caller's principal, $5 acting as a customer (never, here).
const args = (r: CustodyReach, self: string) => [r.all, r.department, r.assigned, self, false]

export class TrackingReadRepository implements TrackingReadPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<TrackingReadPort['list']>[0],
    f: Parameters<TrackingReadPort['list']>[1],
    self: string,
    r: CustodyReach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('t', 'updated_at')} mark from tracking t where ${REACH}
 AND ($6::uuid IS NULL OR t.job=$6) AND ($7::uuid IS NULL OR t.vehicle=$7)
 AND ($8::uuid IS NULL OR t.unit=$8) AND ($9::uuid IS NULL OR t.authority=$9)
 AND ($10::text IS NULL OR t.state=$10)
 AND ($11::timestamptz IS NULL OR t.updated_at>$11)
 AND ($12::timestamptz IS NULL OR (t.updated_at,t.id)>($12,$13::uuid))
 ORDER BY t.updated_at,t.id LIMIT $14`,
      [
        ...args(r, self),
        f.job ?? null,
        f.vehicle ?? null,
        f.unit ?? null,
        f.authority ?? null,
        f.state ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
  async find(id: string, self: string, r: CustodyReach) {
    const row = (
      await this.db.query(`select ${COLS} from tracking t where t.id=$6 AND ${REACH}`, [
        ...args(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
  async positions(
    id: string,
    range: Parameters<TrackingReadPort['positions']>[1],
    p: Parameters<TrackingReadPort['positions']>[2],
    self: string,
    r: CustodyReach,
  ) {
    const seen = await this.db.query(`select 1 from tracking t where t.id=$6 AND ${REACH}`, [
      ...args(r, self),
      id,
    ])
    if (!seen.length) return null
    // The trail runs in the order the readings were taken, which is also the paging order.
    const rows = await this.db.query(
      `select x.id,${T('x', 'captured')} captured,x.lat::float8 lat,x.lon::float8 lon,x.accuracy_m::float8 accuracy_m,
 ${T('x', 'captured')} mark from position x where x.tracking=$1
 AND x.captured>=$2 AND x.captured<=$3
 AND ($4::timestamptz IS NULL OR x.updated_at>$4)
 AND ($5::timestamptz IS NULL OR (x.captured,x.id)>($5,$6::uuid))
 ORDER BY x.captured,x.id LIMIT $7`,
      [
        id,
        range.from,
        range.until,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map(shape)
  }
}
