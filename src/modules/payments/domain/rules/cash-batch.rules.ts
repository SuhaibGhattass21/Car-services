import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export const CASH_BATCH_STATES = ['submitted', 'disputed', 'settled']
const MAX_MINOR = 1_000_000_000_000
const obj = (body: unknown, allowed: string[]) => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !allowed.includes(k))) throw new InvalidInput()
  return b
}
const text = (v: unknown, max: number) => {
  if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > max) throw new InvalidInput()
  return v.trim()
}
export const isDay = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(s + 'T00:00:00Z')
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

/** A daily cash batch as it is read back. Amounts are EGP minor units; variance is actual minus expected. */
export type CashBatch = {
  id: string
  version: number
  created_at: string
  updated_at: string
  agent: string
  day: string
  expected: number
  actual: number
  variance: number
  reviewer?: string
  reason?: string
  state: string
}
export type CashBatchSummary = { id: string; day: string; state: string }
export type NewCashBatch = { day: string; receipts: string[]; actual: number; reason?: string }
export function newCashBatchOf(body: unknown): NewCashBatch {
  const b = obj(body, ['day', 'receipts', 'actual', 'reason'])
  if (typeof b.day !== 'string' || !isDay(b.day)) throw new InvalidInput()
  if (!Array.isArray(b.receipts) || b.receipts.length < 1 || b.receipts.length > 200)
    throw new InvalidInput()
  const receipts = b.receipts.map((x) => {
    if (typeof x !== 'string' || !isUuid(x)) throw new InvalidInput()
    return x.toLowerCase()
  })
  if (new Set(receipts).size !== receipts.length) throw new InvalidInput()
  if (
    typeof b.actual !== 'number' ||
    !Number.isInteger(b.actual) ||
    b.actual < 0 ||
    b.actual > MAX_MINOR
  )
    throw new InvalidInput()
  const v: NewCashBatch = { day: b.day, receipts, actual: b.actual }
  if (b.reason !== undefined) v.reason = text(b.reason, 2000)
  return v
}
export type CashBatchSettle = { decision: 'settle' | 'dispute'; reason?: string }
export function cashBatchSettleOf(body: unknown): CashBatchSettle {
  const b = obj(body, ['decision', 'reason'])
  if (b.decision !== 'settle' && b.decision !== 'dispute') throw new InvalidInput()
  const v: CashBatchSettle = { decision: b.decision }
  if (b.reason !== undefined) v.reason = text(b.reason, 2000)
  if (v.decision === 'dispute' && v.reason === undefined) throw new InvalidInput()
  return v
}
export const CASH_BATCH_FILTERS = ['agent', 'reviewer', 'state']
export type CashBatchFilters = Partial<Record<'agent' | 'reviewer' | 'state', string>>
export function cashBatchFiltersOf(q: Record<string, unknown>): CashBatchFilters {
  const f: CashBatchFilters = {}
  for (const k of ['agent', 'reviewer'] as const) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  if (q.state !== undefined) {
    if (!CASH_BATCH_STATES.includes(q.state as string)) throw new InvalidInput()
    f.state = q.state as string
  }
  return f
}
export const cashBatchListing = (f: CashBatchFilters) =>
  'cash-batches:' + JSON.stringify([f.agent, f.reviewer, f.state])
