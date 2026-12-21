import type { Receipt } from '../../../../shared/receipt'
import type { NewPayment } from '../../domain/rules/payment-create.rules'
import type { PaymentReach } from './payment-read.port'

export type CreatePaymentRefusal =
  | 'conflict'
  | 'not_found'
  | 'request_closed'
  | 'invalid_job'
  | 'invalid_asset'
  | 'future_received'
  | 'no_reviewer'
export type CreatePaymentOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: CreatePaymentRefusal }
/** A customer pays for their own request. Staff pay for requests they reach. */
export type Payer = { customer: true } | { customer: false; reach: PaymentReach }
export interface PaymentCreatePort {
  create(i: {
    value: NewPayment
    principal: string
    who: Payer
    key: string
    requestHash: string
    correlation: string
  }): Promise<CreatePaymentOutcome>
}
