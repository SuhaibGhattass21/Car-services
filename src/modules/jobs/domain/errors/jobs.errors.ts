import { DomainError, type ErrorKind } from '../../../../shared/errors'

export const APPOINTMENT_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Appointment not found'],
  stale: ['stale', 'STALE_VERSION', 'The appointment changed since you read it'],
  invalid_state: ['conflict', 'INVALID_STATE', 'The appointment is not in a state that allows this'],
  request_closed: ['conflict', 'REQUEST_CLOSED', 'The request is no longer open'],
  past: ['invalid', 'INVALID_TIME', 'The time must be in the future'],
  too_far: ['invalid', 'INVALID_TIME', 'The time is too far ahead'],
  no_staff: ['invalid', 'INVALID_ASSIGNEE', 'The assigned person is not active staff'],
  no_capacity: [
    'invalid',
    'NO_CAPACITY',
    'The assigned person is off shift, on leave or already booked then',
  ],
  not_yet: ['invalid', 'VISIT_NOT_DUE', 'The visit time has not come yet'],
  cutoff: ['conflict', 'PAST_CUTOFF', 'This can no longer be changed online. Contact Customer Service'],
}
/** Typed refusal for a store outcome. */
export const appointmentRefusal = (outcome: string) => new DomainError(...APPOINTMENT_REFUSALS[outcome])

export const CALL_CENTER_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  invalid_service: ['invalid', 'INVALID_SERVICES', 'Choose emergency services that are offered'],
  invalid_reference: ['invalid', 'INVALID_REFERENCE', 'Check the make, model and plate'],
}
/** Typed refusal for a store outcome. */
export const callCenterRefusal = (outcome: string) => new DomainError(...CALL_CENTER_REFUSALS[outcome])

export const EMERGENCY_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  busy: [
    'limited',
    'TOO_MANY_OPEN_REQUESTS',
    'This number already has open emergency requests. Try again later',
  ],
  invalid_service: ['invalid', 'INVALID_SERVICES', 'Choose emergency services that are offered'],
  invalid_reference: ['invalid', 'INVALID_REFERENCE', 'Check the make, model and plate'],
  not_found: ['not_found', 'NOT_FOUND', 'Request not found'],
  stale: ['stale', 'STALE_VERSION', 'The request changed since you read it'],
  invalid_asset: [
    'invalid',
    'INVALID_ASSET',
    'Only clean files uploaded for this request can be attached',
  ],
}
/** Typed refusal for a store outcome. */
export const emergencyRefusal = (outcome: string) => new DomainError(...EMERGENCY_REFUSALS[outcome])

export const FEE_OFFER_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Fee offer not found'],
  stale: ['stale', 'STALE_VERSION', 'The fee offer changed since you read it'],
  invalid_state: ['conflict', 'INVALID_STATE', 'The fee offer is not in a state that allows this'],
  request_closed: ['conflict', 'REQUEST_CLOSED', 'The request is no longer open'],
  stale_revision: ['conflict', 'STALE_REVISION', 'A newer fee offer is current. Read it again'],
  self_approval: [
    'invalid',
    'SELF_APPROVAL',
    'A fee offer cannot be approved by the person who proposed it',
  ],
  invalid_charges: ['invalid', 'INVALID_CHARGES', 'Check the charge services'],
  invalid_deposit: ['invalid', 'INVALID_DEPOSIT', 'The deposit cannot be more than the fees'],
  account_required: ['forbidden', 'ACCOUNT_REQUIRED', 'Register an account to act on this offer'],
  code_required: ['invalid', 'CODE_REQUIRED', 'Confirm with the code sent to your phone'],
  invalid_code: ['unauthenticated', 'INVALID_CODE', 'The code is invalid or expired'],
}
/** Typed refusal for a store outcome. */
export const feeOfferRefusal = (outcome: string) => new DomainError(...FEE_OFFER_REFUSALS[outcome])

export const CLOSE_JOB_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Job not found'],
  stale: ['stale', 'STALE_VERSION', 'The job changed since you read it'],
  not_released: ['conflict', 'NOT_RELEASED', 'Release the job before closing it'],
  open_work: ['invalid', 'OPEN_WORK', 'Every work order must be completed or cancelled'],
  qc_pending: ['invalid', 'QC_PENDING', 'Completed work needs a passing quality check'],
  open_hold: ['invalid', 'OPEN_HOLD', 'Clear every hold on the job first'],
  open_balance: ['invalid', 'OPEN_BALANCE', 'Invoices and payments must be settled first'],
  custody_open: ['invalid', 'CUSTODY_OPEN', 'The vehicle must be returned first'],
}
/** Typed refusal for a store outcome. */
export const closeJobRefusal = (outcome: string) => new DomainError(...CLOSE_JOB_REFUSALS[outcome])

export const OPEN_JOB_HOLD_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Job not found'],
  job_closed: ['conflict', 'JOB_CLOSED', 'The job is already closed or terminated'],
  invalid_work: ['invalid', 'INVALID_WORK', 'Choose open work on this job'],
  hold_exists: ['conflict', 'HOLD_EXISTS', 'Your department already holds this'],
}
/** Typed refusal for a store outcome. */
export const openJobHoldRefusal = (outcome: string) =>
  new DomainError(...OPEN_JOB_HOLD_REFUSALS[outcome])

export const JOB_HOLD_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Job hold not found'],
  stale: ['stale', 'STALE_VERSION', 'The hold changed since you read it'],
  not_owner: [
    'forbidden',
    'NOT_OWNING_DEPARTMENT',
    'Only the department that owns this hold can clear it',
  ],
  cleared: ['conflict', 'ALREADY_CLEARED', 'This hold is already cleared'],
  work_closed: ['conflict', 'WORK_CLOSED', 'The job or request is already closed'],
}
/** Typed refusal for a store outcome. */
export const jobHoldRefusal = (outcome: string) => new DomainError(...JOB_HOLD_REFUSALS[outcome])

export const LINKED_REQUEST_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Job not found'],
  job_closed: ['conflict', 'JOB_CLOSED', 'The job is already closed or terminated'],
  invalid_service: ['invalid', 'INVALID_SERVICES', 'Choose services that are offered'],
  duplicate_service: [
    'invalid',
    'DUPLICATE_SERVICE',
    'A chosen service is already on the original request',
  ],
}
/** Typed refusal for a store outcome. */
export const linkedRequestRefusal = (outcome: string) =>
  new DomainError(...LINKED_REQUEST_REFUSALS[outcome])

export const RECLASSIFY_JOB_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Job not found'],
  job_closed: ['conflict', 'JOB_CLOSED', 'The job is already closed or terminated'],
  invalid_item: ['invalid', 'INVALID_ITEM', 'Choose an item on this job'],
  invalid_service: ['invalid', 'INVALID_SERVICES', 'Choose a service that is offered'],
  same_service: ['invalid', 'SAME_SERVICE', 'The item already has this service'],
  duplicate_service: ['invalid', 'DUPLICATE_SERVICE', 'The request already has this service'],
  work_started: ['conflict', 'WORK_STARTED', 'Work on this item has already started'],
  quote_locked: ['conflict', 'QUOTE_LOCKED', 'An approved or accepted quote covers this item'],
}
/** Typed refusal for a store outcome. */
export const reclassifyJobRefusal = (outcome: string) =>
  new DomainError(...RECLASSIFY_JOB_REFUSALS[outcome])

export const REOPEN_JOB_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Job not found'],
  not_closed: ['conflict', 'NOT_CLOSED', 'Only a closed job can be reopened'],
  exception_missing: ['invalid', 'EXCEPTION_NOT_FOUND', 'The authorization record does not exist'],
  exception_mismatch: [
    'invalid',
    'EXCEPTION_MISMATCH',
    'The authorization is not for reopening this job',
  ],
  exception_not_applied: ['invalid', 'EXCEPTION_NOT_APPLIED', 'The authorization has not been applied'],
  exception_used: ['conflict', 'EXCEPTION_USED', 'This authorization was already used'],
  stale_revision: [
    'conflict',
    'STALE_REVISION',
    'The job changed after the authorization was requested',
  ],
}
/** Typed refusal for a store outcome. */
export const reopenJobRefusal = (outcome: string) => new DomainError(...REOPEN_JOB_REFUSALS[outcome])

export const TERMINATE_JOB_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Job not found'],
  stale: ['stale', 'STALE_VERSION', 'The job changed since you read it'],
  not_terminable: ['conflict', 'NOT_TERMINABLE', 'Only a confirmed or active job can be terminated'],
}
/** Typed refusal for a store outcome. */
export const terminateJobRefusal = (outcome: string) =>
  new DomainError(...TERMINATE_JOB_REFUSALS[outcome])

export const WORK_ORDER_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Job not found'],
  stale: ['stale', 'STALE_VERSION', 'The job changed since you read it'],
  job_not_open: ['conflict', 'JOB_NOT_OPEN', 'Work can only be added to a confirmed or active job'],
  invalid_item: ['invalid', 'INVALID_ITEM', 'Choose an item on this job'],
  work_exists: ['conflict', 'WORK_EXISTS', 'This item already has a work order that is not cancelled'],
  invalid_workshop: ['invalid', 'INVALID_WORKSHOP', 'Choose an active workshop'],
  invalid_due: ['invalid', 'INVALID_DUE', 'The due time must be in the future'],
}
/** Typed refusal for a store outcome. */
export const workOrderRefusal = (outcome: string) => new DomainError(...WORK_ORDER_REFUSALS[outcome])

export const RECORD_REQUEST_APPOINTMENT_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Request not found'],
  stale: ['stale', 'STALE_VERSION', 'The request changed since you read it'],
  request_closed: ['conflict', 'REQUEST_CLOSED', 'The request is no longer open'],
  exists: [
    'conflict',
    'APPOINTMENT_EXISTS',
    'This request already has an appointment. Reschedule it instead',
  ],
  past: ['invalid', 'INVALID_TIME', 'The time must be in the future'],
  too_far: ['invalid', 'INVALID_TIME', 'The time is too far ahead'],
}
/** Typed refusal for a store outcome. */
export const recordRequestAppointmentRefusal = (outcome: string) =>
  new DomainError(...RECORD_REQUEST_APPOINTMENT_REFUSALS[outcome])

export const REQUEST_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  customer_required: ['invalid', 'CUSTOMER_REQUIRED', 'Say which customer this request is for'],
  invalid_customer: ['invalid', 'INVALID_CUSTOMER', 'Choose an active customer'],
  not_authorized: ['forbidden', 'NOT_AUTHORIZED', 'You are not authorized to request for this customer'],
  invalid_vehicle: ['invalid', 'INVALID_VEHICLE', 'Choose a vehicle this customer currently owns'],
  invalid_service: ['invalid', 'INVALID_SERVICES', 'Choose services that are offered for this priority'],
}
/** Typed refusal for a store outcome. */
export const requestRefusal = (outcome: string) => new DomainError(...REQUEST_REFUSALS[outcome])

export class AppointmentNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Appointment not found')
  }
}

export class FeeComponentNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Fee component not found')
  }
}

export class FeeOfferNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Fee offer not found')
  }
}

export class JobNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Job not found')
  }
}

export class JobHoldNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Job hold not found')
  }
}

export class RequestNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Request not found')
  }
}

export class RequestItemNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Request item not found')
  }
}

export const CANCEL_REQUEST_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Request not found'],
  stale: ['stale', 'STALE_VERSION', 'The request changed since you read it'],
  request_closed: ['conflict', 'REQUEST_CLOSED', 'The request is no longer open'],
  job_exists: [
    'conflict',
    'JOB_EXISTS',
    'This request already has a job. Operations terminates the job instead',
  ],
}
/** Typed refusal for a store outcome. */
export const cancelRequestRefusal = (outcome: string) =>
  new DomainError(...CANCEL_REQUEST_REFUSALS[outcome])

export const CLASSIFY_REQUEST_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Request not found'],
  stale: ['stale', 'STALE_VERSION', 'The request changed since you read it'],
  wrong_state: ['conflict', 'INVALID_STATE', 'Only a submitted request can be classified'],
  invalid_district: ['invalid', 'INVALID_DISTRICT', 'Choose an active district'],
  invalid_service: ['invalid', 'INVALID_SERVICES', 'Choose services that are offered for this priority'],
  services_missing: [
    'invalid',
    'SERVICES_MISSING',
    'Include every service already on the request. Services are added, not removed',
  ],
  no_reviewer: [
    'unavailable',
    'NO_REVIEWER',
    'No role is set up to review requests. An administrator must grant a role the decide operation',
  ],
}
/** Typed refusal for a store outcome. */
export const classifyRequestRefusal = (outcome: string) =>
  new DomainError(...CLASSIFY_REQUEST_REFUSALS[outcome])

export const CONFIRM_REQUEST_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Request not found'],
  stale: ['stale', 'STALE_VERSION', 'The request changed since you read it'],
}
/** Typed refusal for a store outcome. */
export const confirmRequestRefusal = (outcome: string) =>
  new DomainError(...CONFIRM_REQUEST_REFUSALS[outcome])

export const DECIDE_REQUEST_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Request not found'],
  stale: ['stale', 'STALE_VERSION', 'The request changed since you read it'],
  wrong_state: ['conflict', 'INVALID_STATE', 'Only a request in review can be decided'],
}
/** Typed refusal for a store outcome. */
export const decideRequestRefusal = (outcome: string) =>
  new DomainError(...DECIDE_REQUEST_REFUSALS[outcome])

export const CREATE_OFFER_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Request not found'],
  stale: ['stale', 'STALE_VERSION', 'The request changed since you read it'],
  wrong_state: [
    'conflict',
    'INVALID_STATE',
    'Fees can only be proposed once the request is accepted for fees',
  ],
  invalid_policy: ['invalid', 'INVALID_POLICY', 'The policy must be approved'],
  invalid_charges: ['invalid', 'INVALID_CHARGES', 'Check the charge services'],
  invalid_deposit: ['invalid', 'INVALID_DEPOSIT', 'The deposit cannot be more than the fees'],
}
/** Typed refusal for a store outcome. */
export const createOfferRefusal = (outcome: string) => new DomainError(...CREATE_OFFER_REFUSALS[outcome])

export const PAYMENT_PROOF_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Request not found'],
  stale: ['stale', 'STALE_VERSION', 'The request changed since you read it'],
  wrong_state: ['conflict', 'INVALID_STATE', 'The request is not waiting for a deposit'],
  no_offer: ['conflict', 'OFFER_NOT_ACCEPTED', 'Accept the fee offer before paying the deposit'],
  no_deposit: ['conflict', 'NO_DEPOSIT_DUE', 'This offer needs no deposit'],
  amount_mismatch: ['invalid', 'AMOUNT_MISMATCH', 'The amount must equal the required deposit'],
  payment_exists: [
    'conflict',
    'PAYMENT_EXISTS',
    'A deposit payment is already under review or accepted',
  ],
  invalid_asset: [
    'invalid',
    'INVALID_ASSET',
    'The proof must be a clean file uploaded for this request and not used before',
  ],
  no_reviewer: ['unavailable', 'NO_REVIEWER', 'No Finance role can review the payment yet'],
}
/** Typed refusal for a store outcome. */
export const paymentProofRefusal = (outcome: string) =>
  new DomainError(...PAYMENT_PROOF_REFUSALS[outcome])

export const TRIAGE_REQUEST_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Request not found'],
  stale: ['stale', 'STALE_VERSION', 'The request changed since you read it'],
  wrong_state: ['conflict', 'INVALID_STATE', 'The request is closed, so its triage cannot change'],
  no_triage: ['conflict', 'NO_TRIAGE', 'This request has no triage record'],
}
/** Typed refusal for a store outcome. */
export const triageRequestRefusal = (outcome: string) =>
  new DomainError(...TRIAGE_REQUEST_REFUSALS[outcome])

export const VERIFY_CONTACT_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Request not found'],
  stale: ['stale', 'STALE_VERSION', 'The request changed since you read it'],
  wrong_state: ['conflict', 'INVALID_STATE', 'The request is closed, so its contact cannot be verified'],
  already_verified: ['conflict', 'ALREADY_VERIFIED', 'This contact is already verified'],
  manual_not_allowed: [
    'invalid',
    'MANUAL_NOT_ALLOWED',
    'Manual verification is only for emergencies taken by the call center',
  ],
  otp_not_proven: ['invalid', 'OTP_NOT_PROVEN', 'No phone code was entered for this request'],
}
/** Typed refusal for a store outcome. */
export const verifyContactRefusal = (outcome: string) =>
  new DomainError(...VERIFY_CONTACT_REFUSALS[outcome])

export class TriageNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Triage not found')
  }
}

export class WorkOrderNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Work order not found')
  }
}
