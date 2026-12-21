import { PAYMENT_STATES } from '../enums/payment-state.enum'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export type Payment = {
  id: string
  version: number
  created_at: string
  updated_at: string
  request: string
  job?: string
  method: string
  /** EGP minor units. */
  amount: number
  currency: string
  payer: string
  receiver?: string
  transaction_ref?: string
  proof?: string
  received: string
  verifier?: string
  verified?: string
  rejection?: string
  state: string
}
/** What the customer sees of their own payment. */
export type PaymentStatus = {
  id: string
  method: string
  amount: number
  state: string
  rejection?: string
  received: string
  version: number
}
const KEYS = ['request', 'job', 'receiver', 'proof', 'verifier'] as const
export type PaymentFilters = Partial<Record<(typeof KEYS)[number], string>> & { state?: string }
export const PAYMENT_FILTERS: string[] = [...KEYS, 'state']
export function paymentFiltersOf(q: Record<string, unknown>): PaymentFilters {
  const f: PaymentFilters = {}
  for (const k of KEYS)
    if (q[k] !== undefined) {
      if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
      f[k] = (q[k] as string).toLowerCase()
    }
  if (q.state !== undefined) {
    if (typeof q.state !== 'string' || !(PAYMENT_STATES as readonly string[]).includes(q.state))
      throw new InvalidInput()
    f.state = q.state
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const paymentListing = (f: PaymentFilters) =>
  'payments:' + JSON.stringify(PAYMENT_FILTERS.map((k) => f[k as keyof PaymentFilters]))
