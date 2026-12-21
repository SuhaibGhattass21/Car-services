import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'
import { MAX_AMOUNT } from './fee-offer.rules'

export type PaymentProof = { amount: number; transaction_ref: string; proof: string }
/** A guest reports the InstaPay transfer for the deposit: the amount, the bank's reference and the receipt file. */
export function paymentProofOf(body: unknown): PaymentProof {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['amount', 'transaction_ref', 'proof'].includes(k)))
    throw new InvalidInput()
  if (
    typeof b.amount !== 'number' ||
    !Number.isInteger(b.amount) ||
    b.amount < 1 ||
    b.amount > MAX_AMOUNT
  )
    throw new InvalidInput()
  if (
    typeof b.transaction_ref !== 'string' ||
    b.transaction_ref.trim().length < 1 ||
    b.transaction_ref.length > 100
  )
    throw new InvalidInput()
  if (typeof b.proof !== 'string' || !isUuid(b.proof)) throw new InvalidInput()
  return { amount: b.amount, transaction_ref: b.transaction_ref.trim(), proof: b.proof.toLowerCase() }
}
