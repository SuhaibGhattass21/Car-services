import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export const ADJUSTMENT_KINDS = ['refund', 'credit', 'debit'] as const
export const ADJUSTMENT_STATES = ['requested', 'approved', 'paid', 'applied', 'rejected']
const MAX_MINOR = 1_000_000_000_000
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

export type Adjustment = {
  id: string
  version: number
  created_at: string
  updated_at: string
  invoice?: string
  payment?: string
  kind: string
  /** EGP minor units. */
  amount: number
  reason: string
  destination?: string
  evidence?: string
  state: string
}
export type NewAdjustment = {
  kind: (typeof ADJUSTMENT_KINDS)[number]
  payment?: string
  invoice?: string
  amount: number
  reason: string
  destination?: string
}
export function newAdjustmentOf(body: unknown): NewAdjustment {
  const b = obj(body, ['kind', 'payment', 'invoice', 'amount', 'reason', 'destination'])
  if (!(ADJUSTMENT_KINDS as readonly string[]).includes(b.kind as string)) throw new InvalidInput()
  if (
    typeof b.amount !== 'number' ||
    !Number.isInteger(b.amount) ||
    b.amount < 1 ||
    b.amount > MAX_MINOR
  )
    throw new InvalidInput()
  const v: NewAdjustment = {
    kind: b.kind as NewAdjustment['kind'],
    amount: b.amount,
    reason: text(b.reason, 2000),
  }
  if (b.payment !== undefined) v.payment = id(b.payment)
  if (b.invoice !== undefined) v.invoice = id(b.invoice)
  if (b.destination !== undefined) v.destination = text(b.destination, 500)
  // A refund returns a payment, a credit or debit changes an invoice.
  if (v.kind === 'refund' && v.payment === undefined) throw new InvalidInput()
  if (v.kind !== 'refund' && v.invoice === undefined) throw new InvalidInput()
  return v
}
export type AdjustmentApply = { proof?: string }
export function adjustmentApplyOf(body: unknown): AdjustmentApply {
  const b = obj(body ?? {}, ['proof'])
  return b.proof === undefined ? {} : { proof: id(b.proof) }
}
export const ADJUSTMENT_FILTERS = ['invoice', 'payment', 'evidence', 'state']
export type AdjustmentFilters = Partial<Record<'invoice' | 'payment' | 'evidence' | 'state', string>>
export function adjustmentFiltersOf(q: Record<string, unknown>): AdjustmentFilters {
  const f: AdjustmentFilters = {}
  for (const k of ['invoice', 'payment', 'evidence'] as const) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  if (q.state !== undefined) {
    if (!ADJUSTMENT_STATES.includes(q.state as string)) throw new InvalidInput()
    f.state = q.state as string
  }
  return f
}
export const adjustmentListing = (f: AdjustmentFilters) =>
  'adjustments:' + JSON.stringify([f.invoice, f.payment, f.evidence, f.state])
/** Refunds and financial adjustments are votes on different actions. */
export const voteActionOf = (kind: string) => (kind === 'refund' ? 'refund' : 'financial_adjustment')
