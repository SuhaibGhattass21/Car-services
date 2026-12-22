import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'

export const QUOTE_KINDS = [
  'repair',
  'roadside',
  'diagnostic',
  'addon',
  'transport',
  'substitution',
] as const
export const LINE_KINDS = ['labor', 'part', 'transport', 'service', 'fee'] as const
export const MAX_LINES = 200
export const MAX_MINOR = 1_000_000_000_000
export type QuoteLineInput = {
  work: string
  part?: string
  kind: (typeof LINE_KINDS)[number]
  description: string
  qty: bigint // scale 4
  unit: string
  cost: number
  selling: number
  discount: number
  fee: number
  brand?: string
  condition?: string
  warranty?: string
}
export type NewQuote = {
  kind: (typeof QUOTE_KINDS)[number]
  previous?: string
  offer?: string
  policy: string
  terms: string
  expires: string
  deposit: number
  lines: QuoteLineInput[]
}
/** Kinds that must rest on a validated diagnosis before they are priced. */
export const NEEDS_ESTIMATE: string[] = ['repair', 'addon', 'substitution']

const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
const text = (v: unknown, max = 4000) => {
  if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > max) throw new InvalidInput()
  return v.trim()
}
const minor = (v: unknown) => {
  if (!Number.isInteger(v) || (v as number) < 0 || (v as number) > MAX_MINOR) throw new InvalidInput()
  return v as number
}
const strict = (raw: unknown, keys: string[]) => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new InvalidInput()
  const o = raw as Record<string, unknown>
  if (Object.keys(o).some((k) => !keys.includes(k))) throw new InvalidInput()
  return o
}
/** Quantity is positive with at most four decimals; it is kept as whole ten-thousandths. */
function quantity(v: unknown) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 1_000_000) throw new InvalidInput()
  const scaled = Math.round(v * 1e4)
  if (scaled < 1 || Math.abs(scaled / 1e4 - v) > 1e-9) throw new InvalidInput()
  return BigInt(scaled)
}
function lineOf(raw: unknown): QuoteLineInput {
  const b = strict(raw, [
    'work',
    'part',
    'kind',
    'description',
    'qty',
    'unit',
    'cost',
    'selling',
    'discount',
    'fee',
    'brand',
    'condition',
    'warranty',
  ])
  if (!(LINE_KINDS as readonly string[]).includes(b.kind as string)) throw new InvalidInput()
  const l: QuoteLineInput = {
    work: id(b.work),
    kind: b.kind as QuoteLineInput['kind'],
    description: text(b.description),
    qty: quantity(b.qty),
    unit: text(b.unit, 100),
    cost: minor(b.cost),
    selling: minor(b.selling),
    discount: minor(b.discount),
    fee: minor(b.fee),
  }
  if (b.part !== undefined) l.part = id(b.part)
  for (const k of ['brand', 'condition', 'warranty'] as const)
    if (b[k] !== undefined) l[k] = text(b[k], 500)
  return l
}
export function newQuoteOf(body: unknown): NewQuote {
  const b = strict(body, ['kind', 'previous', 'offer', 'policy', 'terms', 'expires', 'deposit', 'lines'])
  if (!(QUOTE_KINDS as readonly string[]).includes(b.kind as string)) throw new InvalidInput()
  if (typeof b.expires !== 'string' || !isInstant(b.expires)) throw new InvalidInput()
  if (!Array.isArray(b.lines) || b.lines.length < 1 || b.lines.length > MAX_LINES)
    throw new InvalidInput()
  const v: NewQuote = {
    kind: b.kind as NewQuote['kind'],
    policy: id(b.policy),
    terms: text(b.terms),
    expires: new Date(b.expires).toISOString(),
    deposit: minor(b.deposit),
    lines: b.lines.map(lineOf),
  }
  if (b.previous !== undefined) v.previous = id(b.previous)
  if (b.offer !== undefined) v.offer = id(b.offer)
  return v
}
/** A stable text form, since the request hash cannot carry BigInt. */
export const quoteHashOf = (v: NewQuote) =>
  JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x))
