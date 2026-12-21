import type { Receipt } from '../../../../shared/receipt'
import type { PaymentProof } from '../../domain/rules/payment-proof.rules'

export type PaymentProofRefusal =
  | 'conflict'
  | 'not_found'
  | 'stale'
  | 'wrong_state'
  | 'no_offer'
  | 'no_deposit'
  | 'amount_mismatch'
  | 'payment_exists'
  | 'invalid_asset'
  | 'no_reviewer'
export type PaymentProofOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: PaymentProofRefusal }
export interface PaymentProofPort {
  submit(i: {
    request: string
    version: number
    value: PaymentProof
    key: string
    requestHash: string
    correlation: string
  }): Promise<PaymentProofOutcome>
}
