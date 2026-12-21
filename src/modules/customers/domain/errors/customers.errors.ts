import { DomainError, type ErrorKind } from '../../../../shared/errors'

export const ADDRESS_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Address not found'],
  stale: ['stale', 'STALE_VERSION', 'The address changed since you read it'],
  limit: ['invalid', 'ADDRESS_LIMIT', 'Remove a saved address before adding another'],
}
/** Typed refusal for a store outcome. */
export const addressRefusal = (outcome: string) => new DomainError(...ADDRESS_REFUSALS[outcome])

export const CUSTOMER_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Customer not found'],
  stale: ['stale', 'STALE_VERSION', 'The customer changed since you read it'],
  proof: [
    'invalid',
    'OTP_NOT_COMPLETED',
    'The customer must finish the phone code themselves, recently, for this number',
  ],
  inactive: ['conflict', 'CUSTOMER_INACTIVE', 'The customer account is already closed'],
  bad_case: [
    'invalid',
    'CASE_NOT_APPROVED',
    'An approved deletion review for this customer is required',
  ],
  open_jobs: ['invalid', 'OPEN_WORK', 'The customer still has unfinished requests, jobs or disputes'],
  open_balance: ['invalid', 'OPEN_BALANCE', 'The customer still has unsettled invoices or payments'],
}
/** Typed refusal for a store outcome. */
export const customerRefusal = (outcome: string) => new DomainError(...CUSTOMER_REFUSALS[outcome])

export const DELEGATION_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Not found'],
  stale: ['stale', 'STALE_VERSION', 'It changed since you read it'],
  own_phone: ['invalid', 'OWN_PHONE', 'You cannot name your own phone as a representative'],
  exists: [
    'conflict',
    'AUTHORIZATION_EXISTS',
    'This person already holds an open authorization for the vehicle',
  ],
  limit: ['invalid', 'AUTHORIZATION_LIMIT', 'Revoke an open authorization before preparing another'],
  revoked: ['conflict', 'ALREADY_REVOKED', 'This authorization is already revoked'],
}
/** Typed refusal for a store outcome. */
export const delegationRefusal = (outcome: string) => new DomainError(...DELEGATION_REFUSALS[outcome])

export const DELETION_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  pending: ['conflict', 'DELETION_PENDING', 'A deletion request is already being reviewed'],
  no_customer: ['forbidden', 'ROLE_DENIED', 'You are not allowed to do this'],
}
/** Typed refusal for a store outcome. */
export const deletionRefusal = (outcome: string) => new DomainError(...DELETION_REFUSALS[outcome])

export const INTERACTION_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Interaction not found'],
  stale: ['stale', 'STALE_VERSION', 'The interaction changed since you read it'],
  no_staff: ['forbidden', 'ROLE_DENIED', 'You are not allowed to do this'],
  invalid_reference: ['invalid', 'INVALID_REFERENCE', 'The customer, request or job does not exist'],
  mismatch: ['invalid', 'MISMATCHED_LINKS', 'The customer, request and job do not belong together'],
  out_of_reach: ['invalid', 'INVALID_REFERENCE', 'The customer, request or job does not exist'],
  future: ['invalid', 'INVALID_OCCURRED', 'The interaction cannot be in the future'],
  no_follow_up: ['invalid', 'NO_FOLLOW_UP', 'This interaction has no follow-up to close'],
  completed: ['conflict', 'ALREADY_COMPLETED', 'The follow-up is already closed'],
}
/** Typed refusal for a store outcome. */
export const interactionRefusal = (outcome: string) => new DomainError(...INTERACTION_REFUSALS[outcome])

export const PHONE_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  invalid: ['unauthenticated', 'INVALID_CODE', 'A code is invalid or expired'],
  same_phone: ['invalid', 'SAME_PHONE', 'The new phone is the one you already have'],
  taken: ['conflict', 'PHONE_REGISTERED', 'This phone is already registered'],
  no_customer: ['forbidden', 'ROLE_DENIED', 'You are not allowed to do this'],
}
/** Typed refusal for a store outcome. */
export const phoneRefusal = (outcome: string) => new DomainError(...PHONE_REFUSALS[outcome])

export const PROFILE_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Profile not found'],
  stale: ['stale', 'STALE_VERSION', 'The profile changed since you read it'],
  no_change: ['invalid', 'NO_CHANGE', 'Nothing would change'],
}
/** Typed refusal for a store outcome. */
export const profileRefusal = (outcome: string) => new DomainError(...PROFILE_REFUSALS[outcome])

export const MERGE_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Reference not found'],
  stale: ['stale', 'STALE_VERSION', 'The reference changed since you read it'],
  same: ['invalid', 'SAME_REFERENCE', 'A reference cannot be merged into itself'],
  family: ['invalid', 'FAMILY_MISMATCH', 'Both references must belong to the named family'],
  parent: ['invalid', 'PARENT_MISMATCH', 'Both references must sit under the same parent'],
  inactive: ['invalid', 'SURVIVOR_INACTIVE', 'The surviving reference must be active'],
  unique: ['conflict', 'MERGE_CONFLICT', 'Merging would break a unique key'],
}
/** Typed refusal for a store outcome. */
export const mergeRefusal = (outcome: string) => new DomainError(...MERGE_REFUSALS[outcome])

export const REQUEST_DELEGATION_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Request not found'],
  stale: ['stale', 'STALE_VERSION', 'The request changed since you read it'],
  own_phone: ['invalid', 'OWN_PHONE', 'You cannot name your own phone as a representative'],
  not_open: ['conflict', 'REQUEST_CLOSED', 'This request can no longer take a representative'],
  exists: ['conflict', 'REPRESENTATIVE_EXISTS', 'This request already has a representative'],
  exceeds: ['invalid', 'EXCEEDS_AUTHORIZATION', 'The prepared authorization does not allow this much'],
}
/** Typed refusal for a store outcome. */
export const requestDelegationRefusal = (outcome: string) =>
  new DomainError(...REQUEST_DELEGATION_REFUSALS[outcome])

export const VEHICLE_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Vehicle not found'],
  stale: ['stale', 'STALE_VERSION', 'The vehicle changed since you read it'],
  // Deliberately says nothing about who the current owner is.
  review: [
    'conflict',
    'OWNERSHIP_REVIEW',
    'This plate needs an ownership review. Customer Service will contact you',
  ],
  invalid_reference: ['invalid', 'INVALID_REFERENCE', 'Check the make, model and colour'],
  unknown_customer: ['invalid', 'UNKNOWN_CUSTOMER', 'The customer does not exist'],
  customer_required: ['invalid', 'CUSTOMER_REQUIRED', 'Say which customer owns the vehicle'],
  restricted: ['forbidden', 'FIELD_RESTRICTED', 'Only staff can change this field'],
  mileage_decrease: ['invalid', 'MILEAGE_DECREASE', 'The mileage cannot go down'],
  no_change: ['invalid', 'NO_CHANGE', 'Nothing would change'],
  no_owner: ['invalid', 'NO_CURRENT_OWNER', 'The vehicle has no current owner to transfer from'],
  same_owner: ['invalid', 'SAME_OWNER', 'The new owner already owns the vehicle'],
  bad_date: ['invalid', 'INVALID_EFFECTIVE_DATE', 'The transfer date is not allowed'],
  bad_consent: ['invalid', 'INVALID_CONSENT', 'The consent must be a clean uploaded file'],
  bad_jobs: [
    'invalid',
    'INVALID_SHARED_JOBS',
    "Shared jobs must be the previous owner's jobs on this vehicle",
  ],
  no_staff: ['forbidden', 'ROLE_DENIED', 'You are not allowed to do this'],
}
/** Typed refusal for a store outcome. */
export const vehicleRefusal = (outcome: string) => new DomainError(...VEHICLE_REFUSALS[outcome])

export class AddressNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Address not found')
  }
}

export class CustomerNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Customer not found')
  }
}

export class DeletionNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'There is no deletion request')
  }
}

export class InteractionNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Interaction not found')
  }
}

export class OwnershipNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Ownership not found')
  }
}

export class ProfileNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Profile not found')
  }
}

export class VehicleNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Vehicle not found')
  }
}
