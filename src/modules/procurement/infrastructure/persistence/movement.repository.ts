import type { DataSource } from 'typeorm'
import type { MovementPort } from '../../application/ports/movement.port'
import type { Movement } from '../../domain/rules/movement.rules'
import { PURCHASE_RULE, reachArgs } from './purchase-reach.repository'

const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
/** A movement is reached through the purchase its line belongs to. */
const FROM = `movement m join purchase_line pl ON pl.id=m.line join purchase p ON p.id=pl.purchase left join job j ON j.id=p.job`
const COLS = `m.id,m.version,m.line,m.work,m.kind,m.qty,m.source,m.destination,m.receiver,m.reason,m.original,
 ${T('m.created_at')} created_at,${T('m.updated_at')} updated_at,${T('m.occurred')} occurred`
const shape = (r: Record<string, unknown>): Movement => {
  for (const k of Object.keys(r)) if (r[k] === null) delete r[k]
  return { ...r, qty: Number(r.qty) } as unknown as Movement
}

export class MovementRepository implements MovementPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<MovementPort['list']>[0],
    f: Parameters<MovementPort['list']>[1],
    self: string,
    r: Parameters<MovementPort['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('m.updated_at')} mark from ${FROM} where ${PURCHASE_RULE}
 AND ($5::uuid IS NULL OR m.line=$5) AND ($6::uuid IS NULL OR m.work=$6) AND ($7::uuid IS NULL OR m.receiver=$7)
 AND ($8::uuid IS NULL OR m.original=$8)
 AND ($9::timestamptz IS NULL OR m.updated_at>$9)
 AND ($10::timestamptz IS NULL OR (m.updated_at,m.id)>($10,$11::uuid))
 ORDER BY m.updated_at,m.id LIMIT $12`,
      [
        ...reachArgs(r, self),
        f.line ?? null,
        f.work ?? null,
        f.receiver ?? null,
        f.original ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map((x: Record<string, unknown>) => ({ ...shape(x), mark: x.mark as string }))
  }
  async find(id: string, self: string, r: Parameters<MovementPort['find']>[2]) {
    const row = (
      await this.db.query(`select ${COLS} from ${FROM} where m.id=$5 AND ${PURCHASE_RULE}`, [
        ...reachArgs(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
}
