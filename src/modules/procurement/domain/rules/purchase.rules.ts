import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export const PURCHASE_STATES = [
  'draft',
  'approved',
  'ordered',
  'partial',
  'received',
  'closed',
  'cancelled',
]
export const MAX_ORDER_LINES = 100
const MAX_MINOR = 1_000_000_000_000

export type PurchaseFilter = { job?: string; department?: string; provider?: string; state?: string }
export const PURCHASE_FILTER_NAMES = ['job', 'department', 'provider', 'state']
export function purchaseFilterOf(q: Record<string, unknown>): PurchaseFilter {
  const f: PurchaseFilter = {}
  for (const k of ['job', 'department', 'provider'] as const) {
    const v = q[k]
    if (v === undefined) continue
    if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
    f[k] = v.toLowerCase()
  }
  if (q.state !== undefined) {
    if (typeof q.state !== 'string' || !PURCHASE_STATES.includes(q.state)) throw new InvalidInput()
    f.state = q.state
  }
  return f
}
/** Cursors are bound to the filters they were made under. */
export const purchaseListing = (f: PurchaseFilter) =>
  'purchases:' + JSON.stringify([f.job, f.department, f.provider, f.state])

export type PurchaseRecord = {
  id: string
  version: number
  ref: string
  kind: 'job' | 'internal'
  job: string | null
  department: string | null
  provider: string
  location: string
  terms: string
  total: number
  revision: number
  state: string
}

export type OrderLine = {
  description: string
  qty: bigint // scale 4
  unit: string
  cost: number
  quote_line?: string
}
export type NewPurchase = {
  kind: 'job' | 'internal'
  job?: string
  department?: string
  provider: string
  location: string
  terms: string
  lines: OrderLine[]
}
export type PurchaseAction =
  | { type: 'authorize' }
  | { type: 'order' }
  | { type: 'cancel'; reason: string }
  | { type: 'close'; reason?: string }
  | { type: 'revise'; reason: string; lines: OrderLine[] }

const strict = (raw: unknown, keys: string[]) => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new InvalidInput()
  const o = raw as Record<string, unknown>
  if (Object.keys(o).some((k) => !keys.includes(k))) throw new InvalidInput()
  return o
}
const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
const text = (v: unknown, max = 4000) => {
  if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > max) throw new InvalidInput()
  return v.trim()
}
/** Quantity is positive with at most four decimals; it is kept as whole ten-thousandths. */
function quantity(v: unknown) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 1_000_000) throw new InvalidInput()
  const scaled = Math.round(v * 1e4)
  if (scaled < 1 || Math.abs(scaled / 1e4 - v) > 1e-9) throw new InvalidInput()
  return BigInt(scaled)
}
function lineOf(raw: unknown): OrderLine {
  const b = strict(raw, ['description', 'qty', 'unit', 'cost', 'quote_line'])
  if (!Number.isInteger(b.cost) || (b.cost as number) < 0 || (b.cost as number) > MAX_MINOR)
    throw new InvalidInput()
  const l: OrderLine = {
    description: text(b.description),
    qty: quantity(b.qty),
    unit: text(b.unit, 100),
    cost: b.cost as number,
  }
  if (b.quote_line !== undefined) l.quote_line = id(b.quote_line)
  return l
}
const linesOf = (v: unknown) => {
  if (!Array.isArray(v) || v.length < 1 || v.length > MAX_ORDER_LINES) throw new InvalidInput()
  return v.map(lineOf)
}
export function newPurchaseOf(body: unknown): NewPurchase {
  const b = strict(body, ['kind', 'job', 'department', 'provider', 'location', 'terms', 'lines'])
  if (b.kind !== 'job' && b.kind !== 'internal') throw new InvalidInput()
  // A job purchase names its job and an internal expense names its department, never both.
  if (b.kind === 'job' && (b.job === undefined || b.department !== undefined)) throw new InvalidInput()
  if (b.kind === 'internal' && (b.department === undefined || b.job !== undefined))
    throw new InvalidInput()
  const v: NewPurchase = {
    kind: b.kind,
    provider: id(b.provider),
    location: text(b.location, 500),
    terms: text(b.terms),
    lines: linesOf(b.lines),
  }
  if (b.job !== undefined) v.job = id(b.job)
  if (b.department !== undefined) v.department = id(b.department)
  if (v.kind === 'internal' && v.lines.some((l) => l.quote_line)) throw new InvalidInput()
  if (v.kind === 'job' && v.lines.some((l) => !l.quote_line)) throw new InvalidInput()
  return v
}
export function purchaseActionOf(type: PurchaseAction['type'], body: unknown): PurchaseAction {
  if (type === 'authorize' || type === 'order') {
    if (body !== undefined && body !== null) strict(body, [])
    return { type }
  }
  if (type === 'cancel') return { type, reason: text(strict(body, ['reason']).reason, 1000) }
  if (type === 'close') {
    const o = body === undefined || body === null ? {} : strict(body, ['reason'])
    return { type, reason: o.reason === undefined ? undefined : text(o.reason, 1000) }
  }
  const o = strict(body, ['lines', 'reason'])
  return { type: 'revise', reason: text(o.reason, 1000), lines: linesOf(o.lines) }
}
/** Whole currency units of qty x cost, rounded half up. */
export const lineTotal = (l: OrderLine) => (l.qty * BigInt(l.cost) + 5_000n) / 10_000n
export const totalOf = (lines: OrderLine[]) => lines.reduce((s, l) => s + lineTotal(l), 0n)
/** A stable text form, since the request hash cannot carry BigInt. */
export const hashText = (v: unknown) =>
  JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x))
