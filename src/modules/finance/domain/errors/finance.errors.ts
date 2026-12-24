import { DomainError, type ErrorKind } from '../../../../shared/errors'

type Table = Record<string, [ErrorKind, string, string]>
export const refusalOf = (table: Table, outcome: string) => new DomainError(...table[outcome])
const KEY: [ErrorKind, string, string] = [
  'conflict',
  'IDEMPOTENCY_CONFLICT',
  'This request key was already used with different content',
]
export class ExpenseNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Expense not found')
  }
}
export const CREATE_EXPENSE_REFUSALS: Table = {
  conflict: KEY,
  not_found: ['not_found', 'NOT_FOUND', 'Job or purchase not found'],
  bad_category: [
    'invalid',
    'INVALID_CATEGORY',
    'The category must be an active approved expense category',
  ],
  bad_provider: [
    'invalid',
    'INVALID_PROVIDER',
    'The provider must be an active provider of the directory',
  ],
  bad_asset: ['invalid', 'INVALID_ASSET', 'The evidence must be a clean file uploaded by you'],
  mismatch: ['invalid', 'ATTRIBUTION_MISMATCH', 'The job, purchase and provider do not belong together'],
  internal_purchase: [
    'invalid',
    'INTERNAL_PURCHASE',
    'An internal purchase is an operating expense and cannot be charged to a job',
  ],
  future: ['invalid', 'INCURRED_IN_FUTURE', 'An expense cannot be incurred in the future'],
  duplicate: [
    'conflict',
    'DUPLICATE_EXPENSE',
    'This payee already has an open expense with the same document and amount',
  ],
}
export const ACT_EXPENSE_REFUSALS: Table = {
  conflict: KEY,
  not_found: ['not_found', 'NOT_FOUND', 'Expense not found'],
  stale: ['stale', 'STALE_VERSION', 'The expense changed since you read it'],
  not_draft: ['conflict', 'NOT_DRAFT', 'Only a draft expense can be disputed'],
  not_open: ['conflict', 'NOT_OPEN', 'Only a draft or disputed expense can be approved'],
  approved: ['conflict', 'ALREADY_APPROVED', 'An approved expense cannot be voided'],
  void: ['conflict', 'ALREADY_VOID', 'This expense is already void'],
  no_evidence: [
    'conflict',
    'NO_EVIDENCE',
    'An expense needs clean proof of the payment before it is recognised',
  ],
  duplicate_recognition: [
    'conflict',
    'DUPLICATE_RECOGNITION',
    'The same payment is already recognised as another expense',
  ],
}

export class SettlementNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Settlement not found')
  }
}
export const CREATE_SETTLEMENT_REFUSALS: Table = {
  conflict: KEY,
  bad_provider: [
    'invalid',
    'INVALID_PROVIDER',
    'The provider must be an active provider of the directory',
  ],
  bad_expense: [
    'invalid',
    'INVALID_EXPENSE',
    'Each matched expense must be an approved expense of this payee',
  ],
  over_settled: ['conflict', 'OVER_SETTLED', 'A matched expense would be paid more than its amount'],
  duplicate: [
    'conflict',
    'DUPLICATE_SETTLEMENT',
    'This payee already has an open settlement with the same reference and amount',
  ],
}
const SETTLEMENT_ACT: Table = {
  conflict: KEY,
  not_found: ['not_found', 'NOT_FOUND', 'Settlement not found'],
  stale: ['stale', 'STALE_VERSION', 'The settlement changed since you read it'],
}
const CHANGED: [ErrorKind, string, string] = [
  'conflict',
  'OBLIGATION_CHANGED',
  'A matched expense is no longer approved or would be paid more than its amount',
]
export const APPROVE_SETTLEMENT_REFUSALS: Table = {
  ...SETTLEMENT_ACT,
  not_pending: ['conflict', 'NOT_PENDING', 'Only a pending settlement can be approved'],
  advance_needs_provider: [
    'conflict',
    'ADVANCE_NEEDS_PROVIDER',
    'An advance without matched expenses must name the provider it is paid to',
  ],
  obligation_changed: CHANGED,
}
export const PAY_SETTLEMENT_REFUSALS: Table = {
  ...SETTLEMENT_ACT,
  not_approved: ['conflict', 'NOT_APPROVED', 'Only a settlement approved by a manager can be paid'],
  bad_asset: ['invalid', 'INVALID_ASSET', 'The proof must be a clean file uploaded by you'],
  future: ['invalid', 'PAID_IN_FUTURE', 'A payment cannot be dated in the future'],
  obligation_changed: CHANGED,
}
export const REVERSE_SETTLEMENT_REFUSALS: Table = {
  ...SETTLEMENT_ACT,
  not_paid: ['conflict', 'NOT_PAID', 'Only a paid settlement can be reversed'],
  no_exception: [
    'forbidden',
    'EXCEPTION_REQUIRED',
    'Reversing a payment needs an applied exception for this settlement',
  ],
  bad_asset: ['invalid', 'INVALID_ASSET', 'The proof must be a clean file uploaded by you'],
  stale_exception: [
    'conflict',
    'STALE_EXCEPTION',
    'The settlement changed after the exception was requested; ask again',
  ],
}
