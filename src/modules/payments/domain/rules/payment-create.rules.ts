import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'
import { PAYMENT_METHODS, type PaymentMethod } from '../enums/payment-method.enum'

export const MAX_PAYMENT = 1_000_000_000_000
export type NewPayment = {
  request: string
  job?: string
  method: PaymentMethod
  amount: number
  payer: string
  transaction_ref?: string
  proof?: string
  /** ISO instant. */
  received: string
}
const KEYS = ['request', 'job', 'method', 'amount', 'payer', 'transaction_ref', 'proof', 'received']
/** A payment is reported with who paid, how, and when. InstaPay also needs its reference and proof file. */
export function newPaymentOf(body: unknown): NewPayment {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !KEYS.includes(k))) throw new InvalidInput()
  const id = (v: unknown) => {
    if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
    return v.toLowerCase()
  }
  if (!(PAYMENT_METHODS as readonly string[]).includes(b.method as string)) throw new InvalidInput()
  if (
    typeof b.amount !== 'number' ||
    !Number.isInteger(b.amount) ||
    b.amount < 1 ||
    b.amount > MAX_PAYMENT
  )
    throw new InvalidInput()
  if (typeof b.payer !== 'string' || b.payer.trim().length < 1 || b.payer.length > 200)
    throw new InvalidInput()
  if (typeof b.received !== 'string' || !isInstant(b.received)) throw new InvalidInput()
  const v: NewPayment = {
    request: id(b.request),
    method: b.method as PaymentMethod,
    amount: b.amount,
    payer: b.payer.trim(),
    received: new Date(b.received).toISOString(),
  }
  if (b.job !== undefined) v.job = id(b.job)
  if (b.transaction_ref !== undefined) {
    if (
      typeof b.transaction_ref !== 'string' ||
      b.transaction_ref.trim().length < 1 ||
      b.transaction_ref.length > 100
    )
      throw new InvalidInput()
    v.transaction_ref = b.transaction_ref.trim()
  }
  if (b.proof !== undefined) v.proof = id(b.proof)
  if (v.method === 'instapay' && (v.proof === undefined || v.transaction_ref === undefined))
    throw new InvalidInput()
  return v
}
