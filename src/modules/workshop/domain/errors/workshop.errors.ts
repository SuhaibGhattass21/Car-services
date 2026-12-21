import { DomainError, type ErrorKind } from '../../../../shared/errors'

export class DiagnosisNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Diagnosis not found')
  }
}
export class DiagnosisNotSubmitted extends DomainError {
  constructor() {
    super('conflict', 'NOT_SUBMITTED', 'The diagnosis has not been submitted yet')
  }
}
type Table = Record<string, [ErrorKind, string, string]>
const COMMON: Table = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Diagnosis not found'],
  stale: ['stale', 'STALE_VERSION', 'The diagnosis changed since you read it'],
  not_author: ['forbidden', 'NOT_AUTHOR', 'Only the author can do this'],
}
const FORM: Table = {
  invalid_form: [
    'invalid',
    'INVALID_FORM',
    'The form must be a diagnosis form filled in for this work order',
  ],
  form_in_use: ['conflict', 'FORM_IN_USE', 'This form already belongs to another diagnosis'],
}
export const CREATE_DIAGNOSIS_REFUSALS: Table = {
  ...COMMON,
  ...FORM,
  not_found: ['not_found', 'NOT_FOUND', 'Work order not found'],
  not_staff: ['forbidden', 'ROLE_DENIED', 'Only a staff member can write a diagnosis'],
  work_closed: ['conflict', 'WORK_CLOSED', 'The work order is already completed or cancelled'],
  invalid_workshop: ['invalid', 'INVALID_WORKSHOP', 'The workshop must be an active workshop provider'],
  diagnosis_open: ['conflict', 'DIAGNOSIS_OPEN', 'This work order already has an unfinished diagnosis'],
  invalid_eta: ['invalid', 'INVALID_ETA', 'The completion estimate cannot be in the past'],
}
export const SUBMIT_DIAGNOSIS_REFUSALS: Table = {
  ...COMMON,
  not_draft: ['conflict', 'NOT_DRAFT', 'Only a draft can be submitted'],
}
export const DECIDE_DIAGNOSIS_REFUSALS: Table = {
  ...COMMON,
  author_cannot_decide: [
    'forbidden',
    'AUTHOR_CANNOT_DECIDE',
    'The author of a diagnosis cannot decide on it',
  ],
  not_submitted: ['conflict', 'NOT_SUBMITTED', 'Only a submitted diagnosis can be decided'],
}
export const REVISE_DIAGNOSIS_REFUSALS: Table = {
  ...COMMON,
  ...FORM,
  not_returned: ['conflict', 'NOT_RETURNED', 'Only a returned diagnosis can be revised'],
}
export const refusalOf = (table: Table, outcome: string) => new DomainError(...table[outcome])

export class CompatibilityNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Compatibility not found')
  }
}
export const CREATE_COMPATIBILITY_REFUSALS: Table = {
  conflict: COMMON.conflict,
  invalid_provider: ['invalid', 'INVALID_PROVIDER', 'The provider must be an active supplier'],
  invalid_lookup: [
    'invalid',
    'INVALID_LOOKUP',
    'Make, model and category must be active entries of their own lists, and the model must belong to the make',
  ],
  duplicate: ['conflict', 'DUPLICATE', 'This compatibility is already recorded'],
}

export class JobNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Job not found')
  }
}

export class ProviderNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Provider not found')
  }
}
export const CREATE_PROVIDER_REFUSALS: Table = {
  conflict: COMMON.conflict,
  invalid_contract: ['invalid', 'INVALID_CONTRACT', 'The contract must be a clean file you uploaded'],
  provider_exists: [
    'conflict',
    'PROVIDER_EXISTS',
    'A provider of this kind with this name and phone is already in the directory',
  ],
}

export class RepairLogNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Repair log not found')
  }
}
export const CREATE_REPAIR_LOG_REFUSALS: Table = {
  conflict: COMMON.conflict,
  not_found: ['not_found', 'NOT_FOUND', 'Work order not found'],
  not_staff: ['forbidden', 'ROLE_DENIED', 'Only a staff member can write a repair log'],
  work_closed: ['conflict', 'WORK_CLOSED', 'The work order is cancelled'],
  invalid_provider: ['invalid', 'INVALID_PROVIDER', 'The provider must be an active provider'],
  invalid_completed: ['invalid', 'INVALID_COMPLETED', 'The completion time cannot be in the future'],
}
