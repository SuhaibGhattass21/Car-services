import type { DataSource } from 'typeorm'
import type { InvoiceLinePort } from '../../application/ports/invoice-line.port'
import type { InvoiceLine } from '../../domain/rules/invoice-line.rules'
import { JOB_RULE, reachArgs } from './adjustment-reach.repository'

const T = (c: string) => `to_char(${c} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
/** A line is reached through the job of its invoice. */
const REACH = `exists(select 1 from invoice i join job j on j.id=i.job where i.id=l.invoice AND ${JOB_RULE})`
const COLS = `l.id,l.version,l.invoice,l.quote_line,l.component,l.description,l.qty::float8 qty,l.price::float8 price,
 l.discount::float8 discount,l.total::float8 total,${T('l.created_at')} created_at,${T('l.updated_at')} updated_at`
const shape = (x: Record<string, unknown>) => {
  for (const k of Object.keys(x)) if (x[k] === null) delete x[k]
  return x as unknown as InvoiceLine
}

export class InvoiceLineRepository implements InvoiceLinePort {
  constructor(private readonly db: DataSource) {}
  async list(
    p: Parameters<InvoiceLinePort['list']>[0],
    f: Parameters<InvoiceLinePort['list']>[1],
    self: string,
    r: Parameters<InvoiceLinePort['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLS},${T('l.updated_at')} mark from invoice_line l where ${REACH}
 AND ($5::uuid IS NULL OR l.invoice=$5) AND ($6::uuid IS NULL OR l.quote_line=$6)
 AND ($7::uuid IS NULL OR l.component=$7)
 AND ($8::timestamptz IS NULL OR l.updated_at>$8)
 AND ($9::timestamptz IS NULL OR (l.updated_at,l.id)>($9,$10::uuid))
 ORDER BY l.updated_at,l.id LIMIT $11`,
      [
        ...reachArgs(r, self),
        f.invoice ?? null,
        f.quote_line ?? null,
        f.component ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map((x: Record<string, unknown>) => ({ ...shape(x), mark: x.mark as string }))
  }
  async find(id: string, self: string, r: Parameters<InvoiceLinePort['find']>[2]) {
    const row = (
      await this.db.query(`select ${COLS} from invoice_line l where l.id=$5 AND ${REACH}`, [
        ...reachArgs(r, self),
        id,
      ])
    )[0]
    return row ? shape(row) : null
  }
}
