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

export class AdjustmentNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Adjustment not found')
  }
}
export const CREATE_ADJUSTMENT_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: KEY,
  not_found: ['not_found', 'NOT_FOUND', 'Payment or invoice not found'],
  not_staff: ['forbidden', 'ROLE_DENIED', 'Only a staff member can ask for an adjustment'],
  payment_not_verified: ['conflict', 'PAYMENT_NOT_VERIFIED', 'Only a verified payment can be refunded'],
  invoice_not_adjustable: [
    'conflict',
    'INVOICE_NOT_ADJUSTABLE',
    'Only an issued or settled invoice can be adjusted',
  ],
  mismatch: ['invalid', 'MISMATCH', 'The payment and the invoice must belong to the same job'],
  destination_required: [
    'invalid',
    'DESTINATION_REQUIRED',
    'A refund needs the account or documented method it goes to',
  ],
  wrong_account: [
    'invalid',
    'WRONG_ACCOUNT',
    'A transfer refund must go back to the account the payment came from',
  ],
  amount_exceeds: [
    'invalid',
    'AMOUNT_EXCEEDS',
    'The amount is more than what can be returned or credited',
  ],
}
export const APPLY_ADJUSTMENT_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: KEY,
  not_found: ['not_found', 'NOT_FOUND', 'Adjustment not found'],
  stale: ['stale', 'STALE_VERSION', 'The adjustment changed since you read it'],
  not_applicable: ['conflict', 'NOT_APPLICABLE', 'The adjustment is already applied or rejected'],
  self_apply: ['forbidden', 'SELF_APPLY', 'The person who asked for an adjustment cannot apply it'],
  approvals_missing: [
    'conflict',
    'APPROVALS_MISSING',
    'The Finance manager and the Super Admin must both approve first',
  ],
  proof_required: ['invalid', 'PROOF_REQUIRED', 'A refund needs proof that the money was returned'],
  invalid_proof: ['invalid', 'INVALID_PROOF', 'The proof must be your own clean, unused file'],
  payment_not_verified: ['conflict', 'PAYMENT_NOT_VERIFIED', 'Only a verified payment can be refunded'],
  invoice_not_adjustable: [
    'conflict',
    'INVOICE_NOT_ADJUSTABLE',
    'Only an issued or settled invoice can be adjusted',
  ],
  amount_exceeds: [
    'invalid',
    'AMOUNT_EXCEEDS',
    'The amount is more than what can be returned or credited',
  ],
}

export class AllocationNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Allocation not found')
  }
}

export class CashBatchNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Cash batch not found')
  }
}
export const CREATE_CASH_BATCH_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: KEY,
  not_staff: ['forbidden', 'ROLE_DENIED', 'Only a staff member can hand in cash'],
  future_day: ['invalid', 'INVALID_DAY', 'The day cannot be in the future'],
  receipt_unusable: [
    'invalid',
    'RECEIPT_UNUSABLE',
    'Every receipt must be one of your own cash payments from that day that no batch has taken',
  ],
  reason_required: [
    'invalid',
    'REASON_REQUIRED',
    'Say why the cash handed in differs from what was received',
  ],
  already_submitted: ['conflict', 'ALREADY_SUBMITTED', 'You already handed in a batch for that day'],
}
export const SETTLE_CASH_BATCH_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: KEY,
  not_found: ['not_found', 'NOT_FOUND', 'Cash batch not found'],
  not_staff: ['forbidden', 'ROLE_DENIED', 'Only a staff member can settle a batch'],
  stale: ['stale', 'STALE_VERSION', 'The batch changed since you read it'],
  self_settle: ['forbidden', 'SELF_SETTLE', 'You cannot settle the cash you handed in yourself'],
  already_settled: ['conflict', 'ALREADY_SETTLED', 'This batch is already settled'],
}

export class InvoiceLineNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Invoice line not found')
  }
}

export class InvoiceNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Invoice not found')
  }
}
export const ISSUE_INVOICE_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: KEY,
  not_found: ['not_found', 'NOT_FOUND', 'Invoice not found'],
  stale: ['stale', 'STALE_VERSION', 'The invoice changed since you read it'],
  not_draft: ['conflict', 'NOT_DRAFT', 'Only a draft invoice can be issued'],
  no_lines: ['invalid', 'NO_LINES', 'An invoice needs at least one line'],
  total_mismatch: [
    'invalid',
    'TOTAL_MISMATCH',
    'The lines, discount and taxes do not add up to the invoice total',
  ],
  previous_invalid: [
    'invalid',
    'PREVIOUS_INVALID',
    'The invoice it replaces must be an issued invoice of the same job',
  ],
  issued_exists: [
    'conflict',
    'ISSUED_EXISTS',
    'This job already has an issued invoice; issue the revision that replaces it',
  ],
}
export const BUILD_INVOICE_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: KEY,
  not_found: ['not_found', 'NOT_FOUND', 'Job not found'],
  job_closed: ['conflict', 'JOB_CLOSED', 'A closed or terminated job cannot get a new invoice'],
  invalid_source: [
    'invalid',
    'INVALID_SOURCE',
    'Every charge must be an accepted quote line or fee component of this job',
  ],
  already_billed: ['conflict', 'ALREADY_BILLED', 'A charge is already on another invoice of this job'],
  previous_invalid: [
    'invalid',
    'PREVIOUS_INVALID',
    'The invoice it replaces must be an issued invoice of the same job',
  ],
  previous_replaced: ['conflict', 'PREVIOUS_REPLACED', 'A revision of that invoice already exists'],
  issued_exists: [
    'conflict',
    'ISSUED_EXISTS',
    'This job already has an issued invoice; name it as the one to replace',
  ],
}
