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
  not_authorized: [
    'conflict',
    'NOT_AUTHORIZED',
    'The work order has not been authorized yet, so no repair can be recorded on it',
  ],
  not_started: [
    'conflict',
    'NOT_STARTED',
    'The work has not started yet, so no repair can be recorded on it',
  ],
  invalid_provider: ['invalid', 'INVALID_PROVIDER', 'The provider must be an active provider'],
  invalid_completed: ['invalid', 'INVALID_COMPLETED', 'The completion time cannot be in the future'],
}

export class ReservationNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Reservation not found')
  }
}
export const CREATE_RESERVATION_REFUSALS: Table = {
  conflict: COMMON.conflict,
  not_found: ['not_found', 'NOT_FOUND', 'Work order not found'],
  work_closed: ['conflict', 'WORK_CLOSED', 'The work order is already completed or cancelled'],
  invalid_resource: [
    'invalid',
    'INVALID_RESOURCE',
    'The resource must be available and belong to an active internal workshop',
  ],
  invalid_window: ['invalid', 'INVALID_WINDOW', 'The booking must end in the future'],
  resource_busy: ['conflict', 'RESOURCE_BUSY', 'The resource is already booked in this period'],
}
const RESERVATION_END: Table = {
  conflict: COMMON.conflict,
  not_found: ['not_found', 'NOT_FOUND', 'Reservation not found'],
  stale: ['stale', 'STALE_VERSION', 'The reservation changed since you read it'],
  not_booked: ['conflict', 'NOT_BOOKED', 'Only a booked reservation can be ended'],
}
export const CANCEL_RESERVATION_REFUSALS: Table = {
  ...RESERVATION_END,
  already_started: [
    'conflict',
    'ALREADY_STARTED',
    'The booking has started, so it can only be released',
  ],
}
export const RELEASE_RESERVATION_REFUSALS: Table = {
  ...RESERVATION_END,
  not_started: ['conflict', 'NOT_STARTED', 'The booking has not started, so it can only be cancelled'],
}

export class ResourceNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Resource not found')
  }
}
export const CREATE_RESOURCE_REFUSALS: Table = {
  conflict: COMMON.conflict,
  invalid_workshop: ['invalid', 'INVALID_WORKSHOP', 'The workshop must be an active workshop provider'],
  invalid_staff: ['invalid', 'INVALID_STAFF', 'The staff member must be active'],
  duplicate: [
    'conflict',
    'DUPLICATE',
    'This workshop already has a resource of this kind with this label',
  ],
}

export class WorkOrderNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Work order not found')
  }
}
export class WorkNotAuthorized extends DomainError {
  constructor() {
    super('conflict', 'NOT_AUTHORIZED', 'The work order has not been authorized yet')
  }
}
const WORK: Table = {
  conflict: COMMON.conflict,
  not_found: ['not_found', 'NOT_FOUND', 'Work order not found'],
  stale: ['stale', 'STALE_VERSION', 'The work order changed since you read it'],
  invalid_evidence: [
    'invalid',
    'INVALID_EVIDENCE',
    'Evidence must be clean files you uploaded that are not attached elsewhere',
  ],
}
export const ASSIGN_WORK_REFUSALS: Table = {
  ...WORK,
  work_closed: ['conflict', 'WORK_CLOSED', 'The work order is already completed or cancelled'],
  invalid_workshop: ['invalid', 'INVALID_WORKSHOP', 'The workshop must be an active workshop provider'],
  same_workshop: ['conflict', 'SAME_WORKSHOP', 'The work order is already assigned to this workshop'],
}
export const FEEDBACK_WORK_REFUSALS: Table = {
  ...WORK,
  not_staff: ['forbidden', 'ROLE_DENIED', 'Only a staff member can record feedback'],
  invalid_workshop: ['invalid', 'INVALID_WORKSHOP', 'The workshop must be an active workshop provider'],
  workshop_mismatch: [
    'invalid',
    'WORKSHOP_MISMATCH',
    'The feedback must name the workshop the work order is assigned to',
  ],
}
export const TRANSITION_WORK_REFUSALS: Table = {
  ...WORK,
  event_not_allowed: ['forbidden', 'EVENT_NOT_ALLOWED', 'This event needs a wider grant'],
  invalid_transition: ['conflict', 'INVALID_TRANSITION', 'The work order cannot take this event now'],
  job_not_open: ['conflict', 'JOB_NOT_OPEN', 'The job is not open'],
  scope_not_accepted: ['conflict', 'SCOPE_NOT_ACCEPTED', 'No accepted quotation covers this work order'],
  on_hold: ['conflict', 'ON_HOLD', 'An open hold blocks this work order'],
  no_workshop: ['conflict', 'NO_WORKSHOP', 'Assign a workshop before starting the work'],
  tests_not_passed: [
    'conflict',
    'TESTS_NOT_PASSED',
    'Record a repair log whose latest result is not a failure before completing',
  ],
  no_reviewer: ['conflict', 'NO_REVIEWER', 'No role is set up to review quality control'],
}
