import { DomainError, type ErrorKind } from '../../../../shared/errors'

export class CustodyNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Custody not found')
  }
}
export const CREATE_HANDOVER_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Custody not found'],
  stale: ['stale', 'STALE_VERSION', 'The custody changed since you read it'],
  custody_closed: ['conflict', 'CUSTODY_CLOSED', 'The vehicle has already been returned'],
  job_not_in_custody: ['invalid', 'JOB_NOT_IN_CUSTODY', 'The job does not belong to this custody'],
  wrong_custody_state: [
    'conflict',
    'WRONG_CUSTODY_STATE',
    'A pickup is only for a vehicle not yet held. Every other handover needs a held vehicle',
  ],
  handover_open: [
    'conflict',
    'HANDOVER_OPEN',
    'This job already has an unfinished handover of that kind',
  ],
  invalid_captured: ['invalid', 'INVALID_CAPTURED', 'The capture time cannot be in the future'],
  invalid_pin: [
    'invalid',
    'INVALID_PIN',
    'The location pin cannot be in the future or after the capture',
  ],
  invalid_evidence: [
    'invalid',
    'INVALID_EVIDENCE',
    'Evidence must be clean files you uploaded that are not already attached to a handover',
  ],
  invalid_exception: ['invalid', 'INVALID_EXCEPTION', 'The exception must exist and be approved'],
}
/** Typed refusal for a store outcome. */
export const createHandoverRefusal = (outcome: string) =>
  new DomainError(...CREATE_HANDOVER_REFUSALS[outcome])
