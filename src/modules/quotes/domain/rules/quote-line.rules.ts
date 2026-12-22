import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export type QuoteLineFilter = { quote?: string; work?: string; part?: string }
export const LINE_FILTER_NAMES = ['quote', 'work', 'part']
/** Ids in the filters must be uuids. */
export function quoteLineFilterOf(q: Record<string, unknown>): QuoteLineFilter {
  const f: QuoteLineFilter = {}
  for (const k of LINE_FILTER_NAMES as (keyof QuoteLineFilter)[]) {
    const v = q[k]
    if (v === undefined) continue
    if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
    f[k] = v.toLowerCase()
  }
  return f
}
/** Cursors are bound to the filters they were made under. */
export const quoteLineListing = (f: QuoteLineFilter) =>
  'quote-lines:' + JSON.stringify([f.quote, f.work, f.part])

/** The selling side of a line. Cost and the company fee belong to organization-wide readers only. */
export type QuoteLine = {
  id: string
  version: number
  quote: string
  work: string
  part: string | null
  kind: string
  description: string
  qty: number
  unit: string
  selling: number
  discount: number
  total: number
  brand: string | null
  condition: string | null
  warranty: string | null
}
export type QuoteLineCosts = QuoteLine & { cost: number; fee: number }
/** Drops the internal fields for readers who are not organization-wide. */
export const projectLine = (l: QuoteLineCosts, internal: boolean): QuoteLine | QuoteLineCosts => {
  if (internal) return l
  const { cost, fee, ...selling } = l
  void cost
  void fee
  return selling
}
