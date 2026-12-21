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

export class HandoverNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Handover not found')
  }
}
export class JobNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Job not found')
  }
}
export class HandoverNotSealed extends DomainError {
  constructor() {
    super('conflict', 'NOT_SEALED', 'The packet has not been submitted yet')
  }
}
const COMMON: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Handover not found'],
  stale: ['stale', 'STALE_VERSION', 'The handover changed since you read it'],
}
export const SUBMIT_HANDOVER_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  ...COMMON,
  not_draft: ['conflict', 'NOT_DRAFT', 'Only a draft packet can be submitted'],
  stale_pin: ['invalid', 'INVALID_PIN', 'The location pin must be recent and not in the future'],
  incomplete_checklist: [
    'invalid',
    'INCOMPLETE_CHECKLIST',
    'Record mileage, fuel, exterior, interior, damage, belongings and keys before submitting',
  ],
  location_required: [
    'invalid',
    'LOCATION_EVIDENCE_REQUIRED',
    'A fresh pin with coordinates is needed, or an exception that covers its absence',
  ],
  evidence_required: [
    'invalid',
    'EVIDENCE_REQUIRED',
    'Attach evidence files, or give an exception that covers their absence',
  ],
  invalid_evidence: [
    'invalid',
    'INVALID_EVIDENCE',
    'Evidence must be clean files you uploaded that are not already attached to a handover',
  ],
  invalid_exception: ['invalid', 'INVALID_EXCEPTION', 'The exception must exist and not be rejected'],
}
export const SIGN_HANDOVER_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  ...COMMON,
  not_pending: ['conflict', 'NOT_PENDING', 'Only a submitted packet can be signed'],
  changed_packet: [
    'stale',
    'PACKET_CHANGED',
    'The packet is not the one you were shown. Read it again before signing',
  ],
  invalid_proof: [
    'invalid',
    'INVALID_PROOF',
    'The proof must be a clean file you uploaded that no other signature uses',
  ],
  already_signed: ['conflict', 'ALREADY_SIGNED', 'You have already signed this packet'],
  not_authorized: [
    'forbidden',
    'SIGNER_NOT_AUTHORIZED',
    'A representative may sign only the handovers the owner authorized',
  ],
}
export const VERIFY_HANDOVER_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  ...COMMON,
  not_pending: ['conflict', 'NOT_PENDING', 'Only a submitted packet can be reviewed'],
  changed_packet: [
    'conflict',
    'PACKET_CHANGED',
    'The packet no longer matches the content that was sealed',
  ],
  invalid_exception: ['invalid', 'INVALID_EXCEPTION', 'The exception must exist and be approved'],
  location_missing: [
    'conflict',
    'LOCATION_EVIDENCE_MISSING',
    'The packet has no fresh pin and no approved exception covers it',
  ],
  signatures_missing: [
    'conflict',
    'SIGNATURES_MISSING',
    'Both the customer side and the field side must sign, or an approved exception must cover it',
  ],
  verifier_signed: ['forbidden', 'VERIFIER_SIGNED', 'A signer cannot verify the same packet'],
  wrong_custody_state: [
    'conflict',
    'WRONG_CUSTODY_STATE',
    'The custody is not in the state this handover needs',
  ],
}
export const handoverRefusal = (table: Record<string, [ErrorKind, string, string]>, outcome: string) =>
  new DomainError(...table[outcome])

export const JOB_CUSTODY_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Job not found'],
  stale: ['stale', 'STALE_VERSION', 'The job changed since you read it'],
  job_closed: ['conflict', 'JOB_CLOSED', 'The job is closed, so it cannot take custody of a vehicle'],
  custody_exists: ['conflict', 'CUSTODY_EXISTS', 'This job already belongs to a custody'],
  vehicle_mismatch: ['invalid', 'VEHICLE_MISMATCH', 'The vehicle is not the one this job is for'],
}
export const jobCustodyRefusal = (outcome: string) => new DomainError(...JOB_CUSTODY_REFUSALS[outcome])
