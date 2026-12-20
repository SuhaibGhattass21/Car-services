import { DomainError, type ErrorKind } from '../../../../shared/errors'

export const APPROVAL_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  unknown_target: ['invalid', 'UNKNOWN_TARGET', 'The record to vote on does not exist'],
  stale_revision: [
    'conflict',
    'STALE_REVISION',
    'The record changed since you read it, so the vote does not apply',
  ],
  no_capacity: ['forbidden', 'NO_CAPACITY', 'Your roles do not carry a voting capacity'],
  two_capacities: ['forbidden', 'AMBIGUOUS_CAPACITY', 'Your roles carry more than one voting capacity'],
  capacity_not_allowed: [
    'forbidden',
    'CAPACITY_NOT_ALLOWED',
    'Your capacity cannot vote on this action',
  ],
  own_work: ['invalid', 'OWN_WORK', 'You cannot vote on work you hold yourself'],
  already_voted: [
    'conflict',
    'ALREADY_VOTED',
    'You have already voted on this record, revision and action',
  ],
}
/** Typed refusal for a store outcome. */
export const approvalRefusal = (outcome: string) => new DomainError(...APPROVAL_REFUSALS[outcome])

export const EXCEPTION_RECORD_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Exception record not found'],
  stale: ['stale', 'STALE_VERSION', 'The exception record changed since you read it'],
  unknown_target: ['invalid', 'UNKNOWN_TARGET', 'The record the exception is for does not exist'],
  stale_revision: ['conflict', 'STALE_REVISION', 'The record changed since the exception was asked for'],
  bad_evidence: ['invalid', 'INVALID_EVIDENCE', 'The evidence must be a clean file you own'],
  duplicate: ['conflict', 'DUPLICATE_PENDING', 'The same exception is already waiting for a decision'],
  invalid_state: ['conflict', 'INVALID_STATE', 'The exception record is not waiting for a decision'],
  self_apply: ['invalid', 'SELF_APPLY', 'You cannot apply an exception you asked for'],
  votes_missing: ['invalid', 'VOTES_MISSING', 'The votes this exception needs are not all in'],
}
/** Typed refusal for a store outcome. */
export const exceptionRecordRefusal = (outcome: string) =>
  new DomainError(...EXCEPTION_RECORD_REFUSALS[outcome])

export const RECORD_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Record not found'],
  stale: ['stale', 'STALE_VERSION', 'The record changed since you read it'],
  invalid_state: ['conflict', 'INVALID_STATE', 'The record is already archived'],
  in_use: ['conflict', 'RECORD_IN_USE', 'Active records still depend on this one'],
  no_change: ['invalid', 'NO_CHANGE', 'Nothing would change'],
}
/** Typed refusal for a store outcome. */
export const recordRefusal = (outcome: string) => new DomainError(...RECORD_REFUSALS[outcome])

export const TASK_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Task not found'],
  stale: ['stale', 'STALE_VERSION', 'The task changed since you read it'],
  invalid_state: ['conflict', 'INVALID_STATE', 'The task is not in a state that allows this'],
  taken: ['conflict', 'TASK_TAKEN', 'Someone else already holds this task'],
  not_eligible: [
    'forbidden',
    'NOT_ELIGIBLE',
    'The employee cannot take this task: department, role or status',
  ],
  on_leave: ['invalid', 'STAFF_ON_LEAVE', 'The employee is on approved leave'],
  overloaded: ['invalid', 'WORKLOAD_LIMIT', 'The employee already holds the most tasks allowed'],
  blocked: ['invalid', 'BLOCKED_BY_PREREQUISITE', 'A prerequisite task is not approved yet'],
  invalid_result: ['invalid', 'INVALID_RESULT', 'The result must be a submission you wrote'],
  self_approval: ['invalid', 'SELF_APPROVAL', 'You cannot decide on your own work'],
  same_owner: ['invalid', 'ALREADY_OWNER', 'That employee already holds the task'],
  unknown_successor: ['invalid', 'UNKNOWN_SUCCESSOR', 'The other task does not exist or is finished'],
  unrelated: ['invalid', 'UNRELATED_TASKS', 'The tasks do not belong to the same request or job'],
  dependent: ['invalid', 'DEPENDENT_TASKS', 'One task depends on the other and cannot run in parallel'],
  already_linked: ['conflict', 'ALREADY_LINKED', 'The tasks are already linked'],
}
/** Typed refusal for a store outcome. */
export const taskRefusal = (outcome: string) => new DomainError(...TASK_REFUSALS[outcome])

export class ApprovalNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Approval not found')
  }
}
export class ExceptionRecordNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Exception record not found')
  }
}
export class TaskNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Task not found')
  }
}
export class TransitionNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Transition not found')
  }
}
