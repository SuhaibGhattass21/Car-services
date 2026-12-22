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
