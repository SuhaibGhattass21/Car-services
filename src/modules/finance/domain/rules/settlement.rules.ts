import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'

/** The action an exception record names when it authorizes reversing a paid settlement (D04). */
export const REVERSE_SETTLEMENT_ACTION = 'reverse_settlement'
export const SETTLEMENT_STATES = ['pending', 'approved', 'paid', 'reversed']
const MAX_MINOR = 1_000_000_000_000
/** A payment or advance to a partner. Money paid out, never mixed with customer receipts. */
export type Settlement = {
  id: string
  version: number
  created_at: string
  updated_at: string
  provider?: string
  payee: string
  /** EGP minor units. */
  amount: number
  method: string
  paid_at?: string
  proof?: string
  reference: string
  state: string
}
export const SETTLEMENT_FILTERS = ['provider', 'proof', 'state']
export type SettlementFilters = Partial<Record<'provider' | 'proof' | 'state', string>>
export function settlementFiltersOf(q: Record<string, unknown>): SettlementFilters {
  const f: SettlementFilters = {}
  for (const k of ['provider', 'proof'] as const) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  if (q.state !== undefined) {
    if (!SETTLEMENT_STATES.includes(q.state as string)) throw new InvalidInput()
    f.state = q.state as string
  }
  return f
}
export const settlementListing = (f: SettlementFilters) =>
  'settlements:' + JSON.stringify([f.provider, f.proof, f.state])

const obj = (body: unknown, allowed: string[]) => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !allowed.includes(k))) throw new InvalidInput()
  return b
}
const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
const text = (v: unknown, max: number) => {
  if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > max) throw new InvalidInput()
  return v.trim()
}
const minor = (v: unknown) => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > MAX_MINOR) throw new InvalidInput()
  return v
}
export type SettlementMatch = { expense: string; amount: number }
export type NewSettlement = {
  provider?: string
  payee: string
  amount: number
  method: string
  reference: string
  items: SettlementMatch[]
}
export function newSettlementOf(body: unknown): NewSettlement {
  const b = obj(body, ['provider', 'payee', 'amount', 'method', 'reference', 'items'])
  const v: NewSettlement = {
    payee: text(b.payee, 200),
    amount: minor(b.amount),
    method: text(b.method, 50),
    reference: text(b.reference, 200),
    items: [],
  }
  if (b.provider !== undefined) v.provider = id(b.provider)
  if (b.items !== undefined) {
    if (!Array.isArray(b.items) || b.items.length > 100) throw new InvalidInput()
    v.items = b.items.map((x) => {
      const i = obj(x, ['expense', 'amount'])
      return { expense: id(i.expense), amount: minor(i.amount) }
    })
    if (new Set(v.items.map((x) => x.expense)).size !== v.items.length) throw new InvalidInput()
    // The rest of the payment stays an unallocated advance.
    if (v.items.reduce((a, x) => a + x.amount, 0) > v.amount) throw new InvalidInput()
  }
  return v
}
export type SettlementPayment = { proof: string; paid_at: string }
export function settlementPaymentOf(body: unknown): SettlementPayment {
  const b = obj(body, ['proof', 'paid_at'])
  if (typeof b.paid_at !== 'string' || !isInstant(b.paid_at)) throw new InvalidInput()
  return { proof: id(b.proof), paid_at: new Date(b.paid_at).toISOString() }
}
export type SettlementReversal = { exception_id: string; proof: string; reason: string }
export function settlementReversalOf(body: unknown): SettlementReversal {
  const b = obj(body, ['exception_id', 'proof', 'reason'])
  return { exception_id: id(b.exception_id), proof: id(b.proof), reason: text(b.reason, 2000) }
}
