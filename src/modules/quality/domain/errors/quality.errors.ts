import { DomainError, type ErrorKind } from '../../../../shared/errors'

type Table = Record<string, [ErrorKind, string, string]>
export const refusalOf = (table: Table, outcome: string) => new DomainError(...table[outcome])
export class WorkOrderNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Work order not found')
  }
}
export const CREATE_QC_REFUSALS: Table = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Work order not found'],
  not_staff: ['forbidden', 'ROLE_DENIED', 'Only a staff member can record an inspection'],
  work_not_reviewable: [
    'conflict',
    'WORK_NOT_REVIEWABLE',
    'Only work in progress or completed can be inspected',
  ],
  invalid_form: [
    'invalid',
    'INVALID_FORM',
    'The form must be a quality form filled in for this work order',
  ],
  form_in_use: ['conflict', 'FORM_IN_USE', 'Another inspection already uses this form'],
  not_independent: [
    'conflict',
    'NOT_INDEPENDENT',
    'The reviewer must not have diagnosed or repaired this work order',
  ],
  invalid_item: ['invalid', 'INVALID_ITEM', 'Every checked criterion must be a question of the form'],
  incomplete: [
    'invalid',
    'CHECKLIST_INCOMPLETE',
    'Every required or critical criterion must be checked',
  ],
  invalid_evidence: ['invalid', 'INVALID_EVIDENCE', 'Evidence must be your own clean, unused uploads'],
}
export class CustodyNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Custody not found')
  }
}
export class DeliveryNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Delivery not found')
  }
}
const DELIVERY_COMMON: Table = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Delivery not found'],
}
export const CREATE_DELIVERY_REFUSALS: Table = {
  ...DELIVERY_COMMON,
  not_found: ['not_found', 'NOT_FOUND', 'Job not found'],
  custody_mismatch: ['invalid', 'CUSTODY_MISMATCH', 'The custody must be the one the job runs on'],
  custody_not_held: ['conflict', 'CUSTODY_NOT_HELD', 'The vehicle must be held to plan its delivery'],
  job_not_open: ['conflict', 'JOB_NOT_OPEN', 'The job is not open'],
  delivery_open: ['conflict', 'DELIVERY_OPEN', 'This custody already has a delivery in progress'],
  invalid_leg: [
    'invalid',
    'INVALID_LEG',
    'The leg must be a live delivery leg of this job and custody that no delivery uses',
  ],
  invalid_time: ['invalid', 'INVALID_TIME', 'The planned time must be in the future'],
}
export const OUTCOME_DELIVERY_REFUSALS: Table = {
  ...DELIVERY_COMMON,
  stale: ['stale', 'STALE_VERSION', 'The delivery changed since you read it'],
  delivery_closed: ['conflict', 'DELIVERY_CLOSED', 'The delivery already ended'],
  invalid_time: ['invalid', 'INVALID_TIME', 'The planned time must be in the future'],
  invalid_handover: [
    'invalid',
    'INVALID_HANDOVER',
    'Completion needs a verified return handover of this custody and job that no other delivery used',
  ],
}
export const RELEASE_JOB_REFUSALS: Table = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Job not found'],
  stale: ['stale', 'STALE_VERSION', 'The job changed since you read it'],
  not_releasable: ['conflict', 'JOB_NOT_RELEASABLE', 'Only a job in progress or ready can be released'],
  custody_job: [
    'conflict',
    'CUSTODY_REQUIRES_RETURN',
    'A job with the vehicle in custody is released by a verified return',
  ],
  no_work: ['invalid', 'NO_COMPLETED_WORK', 'The job has no completed work to release'],
  open_work: ['invalid', 'OPEN_WORK', 'Every work order must be completed or cancelled'],
  qc_pending: ['invalid', 'QC_PENDING', 'Completed work needs a passing quality check'],
  open_hold: ['invalid', 'OPEN_HOLD', 'Clear every hold on the job first'],
  open_balance: ['invalid', 'OPEN_BALANCE', 'Invoices and payments must be settled first'],
}
export class QcItemNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Inspection item not found')
  }
}
export class QcReportNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Inspection report not found')
  }
}
const REPORT_COMMON: Table = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Inspection report not found'],
}
const ROUTING: Table = {
  job_not_open: ['conflict', 'JOB_NOT_OPEN', 'The job is closed or ended'],
  no_assignee: ['conflict', 'NO_ASSIGNEE', 'No Operations role can take the corrective work'],
}
export const DECIDE_QC_REFUSALS: Table = {
  ...REPORT_COMMON,
  ...ROUTING,
  stale: ['stale', 'STALE_VERSION', 'The report changed since you read it'],
  already_routed: [
    'conflict',
    'ALREADY_ROUTED',
    'Corrective work already follows this report, so its result is final',
  ],
  critical_failure: [
    'invalid',
    'CRITICAL_FAILURE',
    'A report with a failed critical line can only be decided as failed',
  ],
  failed_items: ['invalid', 'FAILED_ITEMS', 'A report with failed lines cannot pass outright'],
}
export const DISCLOSE_QC_REFUSALS: Table = {
  ...REPORT_COMMON,
  not_disclosable: [
    'conflict',
    'NOT_DISCLOSABLE',
    'Only a conditional report with no critical finding can be disclosed',
  ],
  exception_exists: ['conflict', 'EXCEPTION_EXISTS', 'This report already has a disclosure'],
  no_owner: ['invalid', 'NO_OWNER', 'The job has no customer to disclose to'],
}
export const ROUTE_QC_REFUSALS: Table = {
  ...REPORT_COMMON,
  ...ROUTING,
  not_failed: ['conflict', 'NOT_FAILED', 'Only a failed report is routed to corrective work'],
}
export class ReleaseExceptionNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Disclosure not found')
  }
}
export const RESPOND_EXCEPTION_REFUSALS: Table = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Disclosure not found'],
  already_answered: ['conflict', 'ALREADY_ANSWERED', 'This disclosure was already answered'],
  not_acceptable: [
    'conflict',
    'DISCLOSURE_CHANGED',
    'The inspection changed since it was disclosed, so it can no longer be accepted',
  ],
}

export class ClaimNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Claim not found')
  }
}
export const CLAIM_REFUSALS: Table = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Claim, case or job not found'],
  stale: ['stale', 'STALE_VERSION', 'The claim changed since you read it'],
  not_staff: ['forbidden', 'ROLE_DENIED', 'Only a staff member can do this'],
  case_closed: ['conflict', 'CASE_CLOSED', 'A claim cannot be raised on a closed case'],
  duplicate: ['conflict', 'DUPLICATE_CLAIM', 'This case already has a claim'],
  coverage_mismatch: [
    'invalid',
    'COVERAGE_MISMATCH',
    'The coverage must be recorded warranty terms of the same job as the case',
  ],
  not_pending: ['conflict', 'NOT_PENDING', 'This claim has already been decided'],
  not_reviewed: [
    'conflict',
    'NOT_REVIEWED',
    'The proof and provider terms must be reviewed before a decision',
  ],
  no_coverage: ['conflict', 'NO_COVERAGE', 'A claim without recorded provider terms cannot be accepted'],
  outside_terms: ['conflict', 'OUTSIDE_TERMS', 'The recorded provider terms do not cover this date'],
  invalid_job: [
    'invalid',
    'INVALID_JOB',
    'The corrective job must be a job of the same vehicle as the case',
  ],
}

export class JobNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Job not found')
  }
}

export class SupportCaseNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Support case not found')
  }
}
const KEY_: [ErrorKind, string, string] = [
  'conflict',
  'IDEMPOTENCY_CONFLICT',
  'This request key was already used with different content',
]
export const CREATE_CASE_REFUSALS: Table = {
  conflict: KEY_,
  not_found: ['not_found', 'NOT_FOUND', 'Job, vehicle, customer or handover not found'],
  no_subject: ['invalid', 'NO_SUBJECT', 'Name the customer, job, vehicle or handover the case is about'],
  mismatch: [
    'invalid',
    'SUBJECT_MISMATCH',
    'The job, vehicle, customer and handover do not belong together',
  ],
  pending: ['conflict', 'DELETION_PENDING', 'A deletion request is already open for this customer'],
  bad_asset: ['invalid', 'INVALID_ASSET', 'Evidence must be clean files uploaded by you'],
  not_customer: ['forbidden', 'ROLE_DENIED', 'Only the customer can open a case for themselves'],
}
export const ASSESS_CASE_REFUSALS: Table = {
  conflict: KEY_,
  not_found: ['not_found', 'NOT_FOUND', 'Support case or job not found'],
  stale: ['stale', 'STALE_VERSION', 'The case changed since you read it'],
  not_staff: ['forbidden', 'ROLE_DENIED', 'Only a staff member can assess a case'],
  not_open: ['conflict', 'NOT_OPEN', 'Only an open case can be assessed'],
  mismatch: [
    'invalid',
    'SUBJECT_MISMATCH',
    'The original job must be a job of the same vehicle as the case',
  ],
}
export const RESOLVE_CASE_REFUSALS: Table = {
  conflict: KEY_,
  not_found: ['not_found', 'NOT_FOUND', 'Support case not found'],
  stale: ['stale', 'STALE_VERSION', 'The case changed since you read it'],
  not_review: ['conflict', 'NOT_IN_REVIEW', 'Only a case under review can be resolved'],
  open_work: ['conflict', 'OPEN_WORK', 'The customer still has open requests, jobs or disputes'],
  open_balance: ['conflict', 'OPEN_BALANCE', 'The customer still has an unsettled balance'],
  ownership_unverified: [
    'conflict',
    'OWNERSHIP_UNVERIFIED',
    'No verified ownership record exists for this customer and vehicle',
  ],
  no_job: ['conflict', 'NO_JOB', 'A dispute must name the job whose balance is disputed'],
  open_adjustment: [
    'conflict',
    'OPEN_ADJUSTMENT',
    'An adjustment on this job is still waiting for approval or payout',
  ],
}
export const CLOSE_CASE_REFUSALS: Table = {
  conflict: KEY_,
  not_found: ['not_found', 'NOT_FOUND', 'Support case not found'],
  stale: ['stale', 'STALE_VERSION', 'The case changed since you read it'],
  not_resolved: ['conflict', 'NOT_RESOLVED', 'Only a resolved case can be closed'],
  no_communication: [
    'conflict',
    'NO_COMMUNICATION',
    'Record the outbound contact with the customer before closing',
  ],
}

export class SurveyNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Survey not found')
  }
}
export const RESPOND_SURVEY_REFUSALS: Table = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Survey not found'],
  already_answered: ['conflict', 'ALREADY_ANSWERED', 'This survey was already answered'],
}

export class WarrantyNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Warranty not found')
  }
}
export const CREATE_WARRANTY_REFUSALS: Table = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Covered line not found'],
  line_not_accepted: [
    'conflict',
    'LINE_NOT_ACCEPTED',
    'Coverage can only be recorded for a line of an accepted quotation',
  ],
  bad_provider: [
    'invalid',
    'INVALID_PROVIDER',
    'The provider must be an active provider of the directory',
  ],
  bad_asset: ['invalid', 'INVALID_ASSET', 'The proof must be a clean file uploaded by you'],
  duplicate: ['conflict', 'DUPLICATE_WARRANTY', 'This provider already has the same terms on this line'],
}
