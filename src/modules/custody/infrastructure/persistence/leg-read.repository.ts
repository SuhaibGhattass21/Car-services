import type { DataSource } from 'typeorm'
import type { CustodyReach } from '../../application/ports/custody-read.port'
import type { LegReadPort } from '../../application/ports/leg-read.port'
import { LEG_REACH, T } from './handover-reach.repository'

const COLS = `l.id,l.version,l.job,l.custody,l.dispatch,l.kind,l.mode,l.origin,l.destination,l.offer,l.departure,l.arrival,l.state,
 ${['created_at', 'updated_at', 'planned', 'started', 'finished'].map((c) => `${T('l', c)} ${c}`).join(',')}`
/** Optional fields are left out when empty. */
const shape = (r: Record<string, unknown>) => {
  for (const k of Object.keys(r)) if (r[k] === null) delete r[k]
  return r as never
}
// $1 all, $2 department, $3 assigned, $4 caller's principal, $5 acting as a customer (never, here).
const args = (r: CustodyReach, self: string) => [r.all, r.department, r.assigned, self, false]

export class LegReadRepository implements LegReadPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<LegReadPort['list']>[0],
    f: Parameters<LegReadPort['list']>[1],
    self: string,
    r: CustodyReach,
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('l', 'updated_at')} mark from leg l where ${LEG_REACH}
 AND ($6::uuid IS NULL OR l.job=$6) AND ($7::uuid IS NULL OR l.custody=$7)
 AND ($8::uuid IS NULL OR l.dispatch=$8) AND ($9::uuid IS NULL OR l.offer=$9)
 AND ($10::uuid IS NULL OR l.departure=$10) AND ($11::uuid IS NULL OR l.arrival=$11)
 AND ($12::text IS NULL OR l.state=$12)
 AND ($13::timestamptz IS NULL OR l.updated_at>$13)
 AND ($14::timestamptz IS NULL OR (l.updated_at,l.id)>($14,$15::uuid))
 ORDER BY l.updated_at,l.id LIMIT $16`,
      [
        ...args(r, self),
        f.job ?? null,
        f.custody ?? null,
        f.dispatch ?? null,
        f.offer ?? null,
        f.departure ?? null,
        f.arrival ?? null,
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
      await this.db.query(`select ${COLS} from leg l where l.id=$6 AND ${LEG_REACH}`, [
        ...args(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
}
