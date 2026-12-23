import type { DataSource } from 'typeorm'
import type { AllocationPort } from '../../application/ports/allocation.port'
import type { Allocation } from '../../domain/rules/allocation.rules'
import { REQUEST_RULE, reachArgs } from './adjustment-reach.repository'

const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
/** An allocation is reached through the request of its payment. */
const REACH = `exists(select 1 from payment p join request r on r.id=p.request where p.id=a.payment AND ${REQUEST_RULE})`
const COLS = `a.id,a.version,a.payment,a.invoice_line,a.component,a.quote,a.amount::float8 amount,a.reversed_by,
 ${T('a.created_at')} created_at,${T('a.updated_at')} updated_at`
const shape = (x: Record<string, unknown>) => {
  for (const k of Object.keys(x)) if (x[k] === null) delete x[k]
  return x as unknown as Allocation
}

export class AllocationRepository implements AllocationPort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<AllocationPort['list']>[0],
    f: Parameters<AllocationPort['list']>[1],
    self: string,
    r: Parameters<AllocationPort['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('a.updated_at')} mark from allocation a where ${REACH}
 AND ($5::uuid IS NULL OR a.payment=$5) AND ($6::uuid IS NULL OR a.invoice_line=$6)
 AND ($7::uuid IS NULL OR a.component=$7) AND ($8::uuid IS NULL OR a.quote=$8)
 AND ($9::uuid IS NULL OR a.reversed_by=$9)
 AND ($10::timestamptz IS NULL OR a.updated_at>$10)
 AND ($11::timestamptz IS NULL OR (a.updated_at,a.id)>($11,$12::uuid))
 ORDER BY a.updated_at,a.id LIMIT $13`,
      [
        ...reachArgs(r, self),
        f.payment ?? null,
        f.invoice_line ?? null,
        f.component ?? null,
        f.quote ?? null,
        f.reversed_by ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map((x: Record<string, unknown>) => ({ ...shape(x), mark: x.mark as string }))
  }
  async find(id: string, self: string, r: Parameters<AllocationPort['find']>[2]) {
    const row = (
      await this.db.query(`select ${COLS} from allocation a where a.id=$5 AND ${REACH}`, [
        ...reachArgs(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
}
