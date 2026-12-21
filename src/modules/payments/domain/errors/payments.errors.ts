import { DomainError, type ErrorKind } from '../../../../shared/errors'

export class PaymentNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Payment not found')
  }
}

const KEY: [ErrorKind, string, string] = [
  'conflict',
  'IDEMPOTENCY_CONFLICT',
  'This request key was already used with different content',
]
export const CREATE_PAYMENT_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: KEY,
  not_found: ['not_found', 'NOT_FOUND', 'Request not found'],
  request_closed: ['conflict', 'REQUEST_CLOSED', 'The request is no longer open'],
  invalid_job: ['invalid', 'INVALID_JOB', 'The job does not belong to this request'],
  invalid_asset: ['invalid', 'INVALID_ASSET', 'The proof must be a clean file that no payment uses yet'],
  future_received: [
    'invalid',
    'INVALID_RECEIVED',
    'The payment cannot have been received in the future',
  ],
  cash_restricted: ['forbidden', 'CASH_RESTRICTED', 'Only an authorized collector can record cash'],
  no_reviewer: ['unavailable', 'NO_REVIEWER', 'No Finance role can review the payment yet'],
}
/** Typed refusal for a store outcome. */
export const createPaymentRefusal = (outcome: string) =>
  new DomainError(...CREATE_PAYMENT_REFUSALS[outcome])

export const SETTLE_PAYMENT_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: KEY,
  not_found: ['not_found', 'NOT_FOUND', 'Payment not found'],
  stale: ['stale', 'STALE_VERSION', 'The payment changed since you read it'],
  wrong_state: ['conflict', 'INVALID_STATE', 'The payment is not waiting for review'],
  not_verified: ['conflict', 'NOT_VERIFIED', 'Only verified money can be allocated'],
  duplicate_transaction: [
    'conflict',
    'DUPLICATE_TRANSACTION',
    'Another payment with this transaction reference is already verified',
  ],
  self_verification: [
    'forbidden',
    'SELF_VERIFICATION',
    'The person who received the money cannot verify it',
  ],
  over_allocated: [
    'invalid',
    'OVER_ALLOCATED',
    'The allocations are more than the payment or the charge',
  ],
  invalid_target: ['invalid', 'INVALID_TARGET', 'Each allocation must name a charge on this request'],
}
/** Typed refusal for a store outcome. */
export const settlePaymentRefusal = (outcome: string) =>
  new DomainError(...SETTLE_PAYMENT_REFUSALS[outcome])
