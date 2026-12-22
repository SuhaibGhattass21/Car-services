import { DomainError, type ErrorKind } from '../../../../shared/errors'

type Table = Record<string, [ErrorKind, string, string]>
export const refusalOf = (table: Table, outcome: string) => new DomainError(...table[outcome])

export const ESTIMATE_INPUT_REFUSALS: Table = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Job not found'],
  stale: ['stale', 'STALE_VERSION', 'The job changed since you read it'],
  job_not_open: ['conflict', 'JOB_NOT_OPEN', 'The job is not open'],
  invalid_work: ['invalid', 'INVALID_WORK', 'The work order must belong to this job'],
  work_closed: ['conflict', 'WORK_CLOSED', 'The work order is already completed or cancelled'],
  invalid_diagnosis: ['invalid', 'INVALID_DIAGNOSIS', 'The diagnosis must belong to this work order'],
  diagnosis_not_validated: [
    'conflict',
    'DIAGNOSIS_NOT_VALIDATED',
    'Only a validated diagnosis can be sent for estimating',
  ],
  invalid_offers: [
    'invalid',
    'INVALID_OFFERS',
    'Offers must be current offers for part requests of this work order',
  ],
  no_reviewer: ['conflict', 'NO_REVIEWER', 'No role is set up to receive estimates'],
}

export class JobNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Job not found')
  }
}

const BASE: Table = {
  conflict: ESTIMATE_INPUT_REFUSALS.conflict,
  not_found: ESTIMATE_INPUT_REFUSALS.not_found,
  stale: ESTIMATE_INPUT_REFUSALS.stale,
  job_not_open: ESTIMATE_INPUT_REFUSALS.job_not_open,
}
export const CREATE_QUOTE_REFUSALS: Table = {
  ...BASE,
  invalid_policy: ['invalid', 'INVALID_POLICY', 'The policy must be an approved price policy'],
  unsupported_rounding: [
    'invalid',
    'UNSUPPORTED_ROUNDING',
    'The policy names a rounding method that is not supported',
  ],
  invalid_work: ['invalid', 'INVALID_WORK', 'Every line must belong to a work order of this job'],
  work_closed: ['conflict', 'WORK_CLOSED', 'A work order on the quotation is completed or cancelled'],
  invalid_part: ['invalid', 'INVALID_PART', 'A part must be a request of the same work order'],
  no_estimate: [
    'conflict',
    'NO_VALIDATED_ESTIMATE',
    'Each work order needs a validated diagnosis before it is priced',
  ],
  invalid_offer: [
    'invalid',
    'INVALID_OFFER',
    "The offer must be a usable fee offer of this job's request",
  ],
  invalid_previous: ['invalid', 'INVALID_PREVIOUS', 'The previous quotation must belong to this job'],
  previous_accepted: ['conflict', 'PREVIOUS_ACCEPTED', 'An accepted quotation cannot be revised'],
  previous_superseded: ['conflict', 'PREVIOUS_SUPERSEDED', 'A newer revision of this quotation exists'],
  kind_mismatch: ['invalid', 'KIND_MISMATCH', 'A revision keeps the kind of its previous version'],
  invalid_expiry: ['invalid', 'INVALID_EXPIRY', 'The quotation must expire in the future'],
  deposit_too_high: ['invalid', 'DEPOSIT_TOO_HIGH', 'The deposit cannot exceed the total'],
  discount_needs_approval: [
    'invalid',
    'DISCOUNT_NEEDS_APPROVAL',
    'A discount is added after creation, with Super Admin approval',
  ],
}

export const QUOTATION_REFUSALS: Table = {
  ...BASE,
  not_found: ['not_found', 'NOT_FOUND', 'Quotation not found'],
  stale: ['stale', 'STALE_VERSION', 'The quotation changed since you read it'],
  not_actionable: [
    'conflict',
    'QUOTE_NOT_ACTIONABLE',
    'The quotation is not in a state that allows this',
  ],
  superseded: ['conflict', 'QUOTE_SUPERSEDED', 'A newer revision of this quotation exists'],
  expired: ['conflict', 'QUOTE_EXPIRED', 'The quotation has expired'],
  not_due: ['conflict', 'NOT_EXPIRED', 'The quotation has not reached its expiry'],
  no_estimate: [
    'conflict',
    'NO_VALIDATED_ESTIMATE',
    'Each work order needs a validated diagnosis before the quotation goes to review',
  ],
  no_lines: ['conflict', 'NO_LINES', 'The quotation has no lines'],
  discount_too_high: ['invalid', 'DISCOUNT_TOO_HIGH', 'The discount cannot exceed the total'],
  deposit_too_high: [
    'invalid',
    'DEPOSIT_TOO_HIGH',
    'The deposit cannot exceed the total after the discount',
  ],
  stale_revision: ['stale', 'STALE_REVISION', 'A newer revision of this quotation exists'],
  digest_mismatch: [
    'conflict',
    'DIGEST_MISMATCH',
    'The digest is not the one of the published quotation',
  ],
  invalid_code: ['unauthenticated', 'INVALID_CODE', 'The code is invalid or expired'],
}
