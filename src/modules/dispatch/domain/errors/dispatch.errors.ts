import { DomainError, type ErrorKind } from '../../../../shared/errors'

export const CREATE_DISPATCH_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Job not found'],
  stale: ['stale', 'STALE_VERSION', 'The job changed since you read it'],
  job_not_open: ['conflict', 'JOB_NOT_OPEN', 'Only a confirmed or active job can be dispatched'],
  no_district: [
    'conflict',
    'NO_DISTRICT',
    'The request has no active district yet. Classify it before dispatching',
  ],
  dispatch_exists: ['conflict', 'DISPATCH_EXISTS', 'This job already has a live dispatch'],
  invalid_team: ['invalid', 'INVALID_TEAM', 'Choose a team that exists'],
  cross_district: ['invalid', 'CROSS_DISTRICT', 'The team does not work the district of this request'],
  team_unavailable: ['conflict', 'TEAM_UNAVAILABLE', 'The team is not available'],
  invalid_eta: ['invalid', 'INVALID_ETA', 'The arrival time must be in the future'],
  not_ready: ['invalid', 'NOT_READY', 'Every readiness check must pass before dispatch'],
  invalid_crew: ['invalid', 'INVALID_CREW', 'Each person can be named once, and must be active staff'],
  not_on_team: ['invalid', 'NOT_ON_TEAM', 'Everyone dispatched must be a current member of the team'],
  not_on_shift: ['invalid', 'NOT_ON_SHIFT', 'Everyone dispatched must be on shift now'],
  crew_busy: ['conflict', 'CREW_BUSY', 'Someone named is already on another live dispatch'],
  invalid_unit: ['invalid', 'INVALID_UNIT', 'The unit must be available and belong to this team'],
  invalid_provider: ['invalid', 'INVALID_PROVIDER', 'The tow provider must be an active tow provider'],
}
/** Typed refusal for a store outcome. */
export const createDispatchRefusal = (outcome: string) =>
  new DomainError(...CREATE_DISPATCH_REFUSALS[outcome])

export class DelayNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Delay not found')
  }
}
export const CREATE_DELAY_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Job not found'],
  job_closed: ['conflict', 'JOB_CLOSED', 'The job is closed, so no delay can be added'],
  invalid_dispatch: ['invalid', 'INVALID_DISPATCH', 'The dispatch does not belong to this job'],
  invalid_period: ['invalid', 'INVALID_PERIOD', 'A delay cannot start or end in the future'],
}
/** Typed refusal for a store outcome. */
export const createDelayRefusal = (outcome: string) => new DomainError(...CREATE_DELAY_REFUSALS[outcome])

export class DispatchNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Dispatch not found')
  }
}
export const DISPATCH_STATUS_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Dispatch not found'],
  stale: ['stale', 'STALE_VERSION', 'The dispatch changed since you read it'],
  invalid_transition: [
    'conflict',
    'INVALID_TRANSITION',
    'The dispatch is not in a state where this can happen',
  ],
  invalid_capture: [
    'invalid',
    'INVALID_CAPTURE',
    'The time must not be in the future or before the previous step',
  ],
  crew_cannot_cancel: [
    'forbidden',
    'CREW_CANNOT_CANCEL',
    'Only Operations can cancel a dispatch. Report a failure instead',
  ],
}
/** Typed refusal for a store outcome. */
export const dispatchStatusRefusal = (outcome: string) =>
  new DomainError(...DISPATCH_STATUS_REFUSALS[outcome])

export class DistrictNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'District not found')
  }
}
export const DISTRICT_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  duplicate_code: ['conflict', 'DUPLICATE_CODE', 'A district with this code already exists'],
  not_found: ['not_found', 'NOT_FOUND', 'District or job not found'],
  no_district: ['conflict', 'NO_DISTRICT', 'The request has no district yet. Classify it first'],
  cross_district: ['invalid', 'CROSS_DISTRICT', 'The job is in a different district'],
}
/** Typed refusal for a store outcome. */
export const districtRefusal = (outcome: string) => new DomainError(...DISTRICT_REFUSALS[outcome])

export class FieldReportNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Field report not found')
  }
}
const IDEMPOTENCY: [ErrorKind, string, string] = [
  'conflict',
  'IDEMPOTENCY_CONFLICT',
  'This request key was already used with different content',
]
export const CREATE_FIELD_REPORT_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: IDEMPOTENCY,
  not_found: ['not_found', 'NOT_FOUND', 'Dispatch not found'],
  not_inspector: [
    'forbidden',
    'NOT_INSPECTOR',
    'Only the engineer or technician on the dispatch can file a field report',
  ],
  dispatch_not_active: [
    'conflict',
    'DISPATCH_NOT_ACTIVE',
    'A report can be filed once the crew has accepted, and until the dispatch ends',
  ],
  invalid_work: [
    'invalid',
    'INVALID_WORK',
    'The work order must be authorized or in progress, on the job being dispatched',
  ],
  invalid_completed: ['invalid', 'INVALID_COMPLETED', 'The completion time cannot be in the future'],
}
export const createFieldReportRefusal = (outcome: string) =>
  new DomainError(...CREATE_FIELD_REPORT_REFUSALS[outcome])
export const TOW_DECISION_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: IDEMPOTENCY,
  not_found: ['not_found', 'NOT_FOUND', 'Field report not found'],
  stale: ['stale', 'STALE_VERSION', 'The report changed since you read it'],
  not_tow: [
    'conflict',
    'NOT_TOW_RECOMMENDATION',
    'Only a report that recommends towing needs a tow decision',
  ],
  decision_exists: [
    'conflict',
    'DECISION_EXISTS',
    'A tow decision was already recorded for this report',
  ],
}
export const towDecisionRefusal = (outcome: string) => new DomainError(...TOW_DECISION_REFUSALS[outcome])

export class FleetEventNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Fleet event not found')
  }
}
export const CREATE_FLEET_EVENT_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: IDEMPOTENCY,
  invalid_unit: ['invalid', 'INVALID_UNIT', 'Choose a fleet unit that exists'],
  invalid_occurred: ['invalid', 'INVALID_OCCURRED', 'The event cannot be in the future'],
  invalid_expense: ['invalid', 'INVALID_EXPENSE', 'The expense must exist and not be void'],
  meter_inconsistent: [
    'invalid',
    'METER_INCONSISTENT',
    "The odometer reading conflicts with the unit's earlier or later readings",
  ],
}
export const createFleetEventRefusal = (outcome: string) =>
  new DomainError(...CREATE_FLEET_EVENT_REFUSALS[outcome])

export class FleetUnitNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Fleet unit not found')
  }
}
export const CREATE_FLEET_UNIT_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: IDEMPOTENCY,
  duplicate_plate: ['conflict', 'DUPLICATE_PLATE', 'A fleet unit with this plate already exists'],
  invalid_team: ['invalid', 'INVALID_TEAM', 'Choose a team that exists'],
  invalid_driver: ['invalid', 'INVALID_DRIVER', 'The driver must be active staff'],
}
export const createFleetUnitRefusal = (outcome: string) =>
  new DomainError(...CREATE_FLEET_UNIT_REFUSALS[outcome])

export class TeamMemberNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Team member not found')
  }
}
export const CREATE_TEAM_MEMBER_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: IDEMPOTENCY,
  invalid_team: ['invalid', 'INVALID_TEAM', 'Choose a team that exists'],
  invalid_staff: ['invalid', 'INVALID_STAFF', 'The member must be active staff'],
  overlaps: [
    'conflict',
    'MEMBERSHIP_OVERLAPS',
    'This person is already a member of the team for part of that period',
  ],
}
export const createTeamMemberRefusal = (outcome: string) =>
  new DomainError(...CREATE_TEAM_MEMBER_REFUSALS[outcome])

export class TeamNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Team not found')
  }
}
export const TEAM_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: IDEMPOTENCY,
  not_found: ['not_found', 'NOT_FOUND', 'Team not found'],
  stale: ['stale', 'STALE_VERSION', 'The team changed since you read it'],
  invalid_district: ['invalid', 'INVALID_DISTRICT', 'Choose an active district that exists'],
  duplicate_name: ['conflict', 'DUPLICATE_NAME', 'This district already has a team with that name'],
  unchanged: ['conflict', 'UNCHANGED', 'The team is already like that'],
  live_dispatch: [
    'conflict',
    'LIVE_DISPATCH',
    'The team has a live dispatch. Account for the outstanding work first',
  ],
  invalid_start: ['invalid', 'INVALID_START', 'The change must take effect now or earlier'],
  district_inactive: ['conflict', 'DISTRICT_INACTIVE', "The team's district is not active"],
  invalid_staff: ['invalid', 'INVALID_STAFF', 'The member must be active staff'],
  overlaps: [
    'conflict',
    'MEMBERSHIP_OVERLAPS',
    'This person is already a member of the team for part of that period',
  ],
  schedule_conflict: [
    'conflict',
    'SCHEDULE_CONFLICT',
    'This person is already on another team for part of that period',
  ],
}
export const teamRefusal = (outcome: string) => new DomainError(...TEAM_REFUSALS[outcome])
