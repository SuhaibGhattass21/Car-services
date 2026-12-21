import { DomainError, type ErrorKind } from '../../../../shared/errors'

export const ISSUE_CHALLENGE_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: ['conflict', 'IDEMPOTENCY_CONFLICT', 'This request key was used for a different request'],
  not_found: ['not_found', 'NOT_FOUND', 'Nothing to confirm was found'],
  stale: ['conflict', 'STALE_REVISION', 'A newer revision exists. Reload it and try again'],
  not_actionable: ['invalid', 'NOT_ACTIONABLE', 'This cannot be confirmed in its current state'],
  phone_mismatch: ['invalid', 'PHONE_MISMATCH', 'The code can only be sent to your verified phone'],
  needs_account: ['forbidden', 'ACCOUNT_REQUIRED', 'Sign in to a registered account to confirm this'],
}
/** Typed refusal for a store outcome. */
export const issueChallengeRefusal = (outcome: string) =>
  new DomainError(...ISSUE_CHALLENGE_REFUSALS[outcome])

export class SessionNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Session not found')
  }
}

export const ATTENDANCE_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Attendance not found'],
  stale: ['stale', 'STALE_VERSION', 'The attendance changed. Reload it and try again'],
  invalid_state: ['conflict', 'INVALID_STATE', 'The attendance is not in a state that allows this'],
  self_review: ['invalid', 'SELF_REVIEW', 'You cannot review your own attendance'],
}
/** Typed refusal for a store outcome. */
export const attendanceRefusal = (outcome: string) => new DomainError(...ATTENDANCE_REFUSALS[outcome])

export const DELEGATION_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  unknown_department: ['invalid', 'UNKNOWN_DEPARTMENT', 'The department does not exist or is inactive'],
  unknown_manager: ['invalid', 'UNKNOWN_MANAGER', 'The manager does not exist or is inactive'],
  manager_elsewhere: [
    'invalid',
    'MANAGER_NOT_IN_DEPARTMENT',
    'The manager does not belong to the department',
  ],
  unknown_delegate: ['invalid', 'UNKNOWN_DELEGATE', 'The delegate does not exist or is inactive'],
  overlap: [
    'conflict',
    'OVERLAPPING_DELEGATION',
    'That manager already has a delegation in this period',
  ],
}
/** Typed refusal for a store outcome. */
export const delegationRefusal = (outcome: string) => new DomainError(...DELEGATION_REFUSALS[outcome])

export const EVALUATION_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_your_report: ['invalid', 'NOT_YOUR_REPORT', 'You can only evaluate staff you manage directly'],
  period_open: ['invalid', 'PERIOD_NOT_ENDED', 'The evaluation period must end before today'],
  overlap: [
    'conflict',
    'OVERLAPPING_EVALUATION',
    'This person already has an evaluation in that period',
  ],
}
/** Typed refusal for a store outcome. */
export const evaluationRefusal = (outcome: string) => new DomainError(...EVALUATION_REFUSALS[outcome])

export const IDENTITY_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  duplicate: ['conflict', 'DUPLICATE_IDENTITY', 'That login or email is already in use'],
  not_found: ['not_found', 'NOT_FOUND', 'Identity not found'],
  stale: ['stale', 'STALE_VERSION', 'The identity changed. Reload it and try again'],
  invalid_state: ['conflict', 'INVALID_STATE', 'The identity is already disabled'],
  self_disable: ['invalid', 'SELF_DISABLE', 'You cannot disable your own identity'],
}
/** Typed refusal for a store outcome. */
export const identityRefusal = (outcome: string) => new DomainError(...IDENTITY_REFUSALS[outcome])

export const LEAVE_REQUEST_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Leave request not found'],
  not_yours: ['forbidden', 'ROLE_DENIED', 'You can only request leave for yourself'],
  unknown_staff: ['invalid', 'UNKNOWN_STAFF', 'The staff member does not exist or is inactive'],
  overlap: [
    'conflict',
    'OVERLAPPING_LEAVE',
    'There is already a pending or approved request in that period',
  ],
  stale: ['stale', 'STALE_VERSION', 'The request changed. Reload it and try again'],
  invalid_state: ['conflict', 'INVALID_STATE', 'Only a pending request can be decided or withdrawn'],
  self_review: ['invalid', 'SELF_REVIEW', 'You cannot decide your own request'],
}
/** Typed refusal for a store outcome. */
export const leaveRequestRefusal = (outcome: string) =>
  new DomainError(...LEAVE_REQUEST_REFUSALS[outcome])

export const SHIFT_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Shift not found'],
  unknown_staff: [
    'invalid',
    'UNKNOWN_STAFF',
    'The staff member does not exist, is inactive, or is outside your reach',
  ],
  overlap: ['conflict', 'OVERLAPPING_SHIFT', 'The staff member already has a shift in that period'],
  on_leave: ['invalid', 'STAFF_ON_LEAVE', 'The staff member has approved leave in that period'],
  stale: ['stale', 'STALE_VERSION', 'The shift changed. Reload it and try again'],
  invalid_state: ['conflict', 'INVALID_STATE', 'The shift is not in a state that allows this'],
  outside_window: ['invalid', 'OUTSIDE_SHIFT_WINDOW', 'Check-in is only possible around the shift time'],
}
/** Typed refusal for a store outcome. */
export const shiftRefusal = (outcome: string) => new DomainError(...SHIFT_REFUSALS[outcome])

export const STAFF_ROLE_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  unknown_staff: ['invalid', 'UNKNOWN_STAFF', 'The staff member does not exist'],
  staff_not_eligible: ['invalid', 'STAFF_NOT_ELIGIBLE', 'The staff member is not active'],
  unknown_role: ['invalid', 'UNKNOWN_ROLE', 'The role does not exist'],
  inactive_role: ['invalid', 'INACTIVE_ROLE', 'The role is not active'],
  department_mismatch: ['invalid', 'DEPARTMENT_MISMATCH', 'The role belongs to another department'],
  self_assignment: ['invalid', 'SELF_ASSIGNMENT', 'You cannot assign a role to yourself'],
  overlap: [
    'conflict',
    'OVERLAPPING_ASSIGNMENT',
    'The staff member already holds this role in that period',
  ],
}
/** Typed refusal for a store outcome. */
export const staffRoleRefusal = (outcome: string) => new DomainError(...STAFF_ROLE_REFUSALS[outcome])

export const STAFF_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  duplicate: [
    'conflict',
    'DUPLICATE_STAFF',
    'That identity or employee number already has a staff record',
  ],
  unknown_actor: [
    'invalid',
    'UNKNOWN_IDENTITY',
    'The identity does not exist or is not a staff identity',
  ],
  kind_mismatch: [
    'invalid',
    'EMPLOYMENT_MISMATCH',
    'The identity kind does not match the employment type',
  ],
  identity_disabled: [
    'invalid',
    'IDENTITY_DISABLED',
    'The identity is disabled, so the record cannot be active',
  ],
  unknown_department: ['invalid', 'UNKNOWN_DEPARTMENT', 'The department does not exist or is inactive'],
  unknown_manager: ['invalid', 'UNKNOWN_MANAGER', 'The manager does not exist or is inactive'],
  not_found: ['not_found', 'NOT_FOUND', 'Staff record not found'],
  stale: ['stale', 'STALE_VERSION', 'The staff record changed. Reload it and try again'],
  invalid_state: ['conflict', 'INVALID_STATE', 'The staff record is already inactive'],
  self_suspend: ['invalid', 'SELF_SUSPEND', 'You cannot suspend yourself'],
}
/** Typed refusal for a store outcome. */
export const staffRefusal = (outcome: string) => new DomainError(...STAFF_REFUSALS[outcome])

export const TRAINING_RECORD_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Training record not found'],
  unknown_staff: [
    'invalid',
    'UNKNOWN_STAFF',
    'The staff member does not exist, is inactive, or is outside your reach',
  ],
  bad_proof: [
    'invalid',
    'INVALID_PROOF',
    'The proof file does not exist, is not scanned clean, or is not yours',
  ],
  stale: ['stale', 'STALE_VERSION', 'The record changed. Reload it and try again'],
  invalid_state: ['conflict', 'INVALID_STATE', 'The record is not in a state that allows this'],
  expiry_conflict: ['invalid', 'EXPIRY_BEFORE_COMPLETION', 'The completion is not before the expiry'],
  no_proof: ['invalid', 'PROOF_REQUIRED', 'There is no proof to check'],
  expired: ['invalid', 'ALREADY_EXPIRED', 'The record has already expired'],
  self_verify: ['invalid', 'SELF_VERIFY', 'Someone else must verify your record'],
}
/** Typed refusal for a store outcome. */
export const trainingRecordRefusal = (outcome: string) =>
  new DomainError(...TRAINING_RECORD_REFUSALS[outcome])

export class AttendanceNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Attendance not found')
  }
}

export class DelegationNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Delegation not found')
  }
}

export class DepartmentNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Department not found')
  }
}

export class EvaluationNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Evaluation not found')
  }
}

export class GrantRuleNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Grant rule not found')
  }
}

export class LeaveRequestNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Leave request not found')
  }
}

export class RoleNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Role not found')
  }
}

export class ShiftNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Shift not found')
  }
}

export class StaffRoleNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Staff role not found')
  }
}

export class StaffRecordNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Staff record not found')
  }
}

export class TrainingRecordNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Training record not found')
  }
}
