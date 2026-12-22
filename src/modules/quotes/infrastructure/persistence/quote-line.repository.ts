import type { DataSource } from 'typeorm'
import type { QuoteLinePort } from '../../application/ports/quote-line.port'
import type { QuoteLineCosts } from '../../domain/rules/quote-line.rules'
import { JOB_RULE, reachArgs } from './quote-reach.repository'

const COLUMNS = `l.id,l.version,l.quote,l.work,l.part,l.kind,l.description,l.qty,l.unit,l.cost,l.selling,l.discount,l.fee,l.total,
 l.brand,l.condition,l.warranty`
const lineOf = (r: Record<string, unknown>): QuoteLineCosts => ({
  id: r.id as string,
  version: r.version as number,
  quote: r.quote as string,
  work: r.work as string,
  part: r.part as string | null,
  kind: r.kind as string,
  description: r.description as string,
  qty: Number(r.qty),
  unit: r.unit as string,
  cost: Number(r.cost),
  selling: Number(r.selling),
  discount: Number(r.discount),
  fee: Number(r.fee),
  total: Number(r.total),
  brand: r.brand as string | null,
  condition: r.condition as string | null,
  warranty: r.warranty as string | null,
})
const FROM = `quote_line l join quotation q ON q.id=l.quote join job j ON j.id=q.job`

export class QuoteLineRepository implements QuoteLinePort {
  constructor(private readonly db: DataSource) {}
  async list(
    f: Parameters<QuoteLinePort['list']>[0],
    p: Parameters<QuoteLinePort['list']>[1],
    self: string,
    r: Parameters<QuoteLinePort['list']>[3],
  ) {
    const rows = await this.db.query(
      `select ${COLUMNS},to_char(l.updated_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') mark from ${FROM}
 where ${JOB_RULE}
 AND ($5::uuid IS NULL OR l.quote=$5) AND ($6::uuid IS NULL OR l.work=$6) AND ($7::uuid IS NULL OR l.part=$7)
 AND ($8::timestamptz IS NULL OR l.updated_at>$8)
 AND ($9::timestamptz IS NULL OR (l.updated_at,l.id)>($9,$10::uuid))
 ORDER BY l.updated_at,l.id LIMIT $11`,
      [
        ...reachArgs(r, self),
        f.quote ?? null,
        f.work ?? null,
        f.part ?? null,
        p.updated_after ?? null,
        p.after?.[0] ?? null,
        p.after?.[1] ?? null,
        p.limit,
      ],
    )
    return rows.map((x: Record<string, unknown>) => ({ ...lineOf(x), mark: x.mark as string }))
  }
  async read(id: string, self: string, r: Parameters<QuoteLinePort['read']>[2]) {
    const rows = await this.db.query(`select ${COLUMNS} from ${FROM} where l.id=$5 AND ${JOB_RULE}`, [
      ...reachArgs(r, self),
      id,
    ])
    return rows[0] ? lineOf(rows[0]) : null
  }
}
