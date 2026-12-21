import type { Receipt } from '../../../../shared/receipt'
import type { AllocationInput } from '../../domain/rules/allocation.rules'
import type { Verdict } from '../../domain/rules/payment-settle.rules'
import type { PaymentReach } from './payment-read.port'

export type SettlePaymentRefusal =
  | 'conflict'
  | 'not_found'
  | 'stale'
  | 'wrong_state'
  | 'not_verified'
  | 'duplicate_transaction'
  | 'self_verification'
  | 'over_allocated'
  | 'invalid_target'
export type SettlePaymentOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: SettlePaymentRefusal }
type Common = {
  id: string
  version: number
  principal: string
  reach: PaymentReach
  key: string
  requestHash: string
  correlation: string
}
export interface PaymentSettlePort {
  allocate(i: Common & { allocations: AllocationInput[] }): Promise<SettlePaymentOutcome>
  verify(i: Common & { verdict: Verdict }): Promise<SettlePaymentOutcome>
}
