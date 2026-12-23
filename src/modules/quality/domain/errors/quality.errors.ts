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
