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
  release_blocked: [
    'conflict',
    'RELEASE_BLOCKED',
    'The vehicle cannot be handed back yet: open work, a hold, an unresolved inspection defect or an unpaid balance on a job in this custody stands in the way. See the release check',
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

export class LegNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Leg not found')
  }
}
const LEG_COMMON: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  custody_closed: ['conflict', 'CUSTODY_CLOSED', 'The vehicle has already been returned'],
}
export const CREATE_LEG_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  ...LEG_COMMON,
  not_found: ['not_found', 'NOT_FOUND', 'Job not found'],
  job_not_in_custody: ['invalid', 'JOB_NOT_IN_CUSTODY', 'The job does not belong to this custody'],
  invalid_dispatch: ['invalid', 'INVALID_DISPATCH', 'The dispatch must belong to the same job'],
  invalid_offer: [
    'invalid',
    'INVALID_OFFER',
    'The fee offer must belong to the job request and be live',
  ],
}
export const TRANSITION_LEG_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  ...LEG_COMMON,
  not_found: ['not_found', 'NOT_FOUND', 'Leg not found'],
  stale: ['stale', 'STALE_VERSION', 'The leg changed since you read it'],
  event_not_allowed: ['forbidden', 'EVENT_NOT_ALLOWED', 'Only Operations can authorize or stop a leg'],
  wrong_state: ['conflict', 'WRONG_LEG_STATE', 'The leg is not in a state that allows this event'],
  fees_not_accepted: ['invalid', 'FEES_NOT_ACCEPTED', 'The leg needs an accepted fee offer'],
  handover_required: ['invalid', 'HANDOVER_REQUIRED', 'Give the handover that records this step'],
  invalid_handover: [
    'invalid',
    'INVALID_HANDOVER',
    'The handover must be another packet of the same job and custody',
  ],
  handover_not_verified: ['conflict', 'HANDOVER_NOT_VERIFIED', 'The departure handover is not verified'],
  handover_not_sealed: ['conflict', 'HANDOVER_NOT_SEALED', 'The arrival handover is still a draft'],
  location_required: [
    'conflict',
    'LOCATION_REQUIRED',
    'The arrival handover needs a recorded location pin or an approved exception',
  ],
  receipt_not_verified: ['conflict', 'RECEIPT_NOT_VERIFIED', 'The arrival handover is not verified'],
}
export const createLegRefusal = (outcome: string) => new DomainError(...CREATE_LEG_REFUSALS[outcome])
export const transitionLegRefusal = (outcome: string) =>
  new DomainError(...TRANSITION_LEG_REFUSALS[outcome])

export class SignatureNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Signature not found')
  }
}

export const TRACK_AUTHORITY_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Vehicle or fleet unit not found'],
  not_staff: ['forbidden', 'ROLE_DENIED', 'Only a staff member can approve tracking'],
  authority_exists: [
    'conflict',
    'AUTHORITY_EXISTS',
    'This device is already approved for tracking this vehicle or unit',
  ],
}
export const trackAuthorityRefusal = (outcome: string) =>
  new DomainError(...TRACK_AUTHORITY_REFUSALS[outcome])

export class TrackingNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Tracking not found')
  }
}
const TRACKING_COMMON: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Tracking not found'],
}
export const CREATE_TRACKING_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  ...TRACKING_COMMON,
  not_found: ['not_found', 'NOT_FOUND', 'Job, vehicle, unit or authority not found'],
  invalid_authority: [
    'invalid',
    'INVALID_AUTHORITY',
    'The authority must be live and approve this device for this vehicle or unit',
  ],
  invalid_association: [
    'invalid',
    'INVALID_ASSOCIATION',
    'The vehicle must be the one on this open job',
  ],
  tracking_exists: ['conflict', 'TRACKING_EXISTS', 'This authority already has a live tracking'],
}
export const END_TRACKING_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  ...TRACKING_COMMON,
  stale: ['stale', 'STALE_VERSION', 'The tracking changed since you read it'],
  already_ended: ['conflict', 'TRACKING_ENDED', 'The tracking has already ended'],
}
export const POSITIONS_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  ...TRACKING_COMMON,
  device_not_bound: [
    'forbidden',
    'DEVICE_NOT_BOUND',
    'This session is not on the device the tracking is bound to',
  ],
  already_ended: ['conflict', 'TRACKING_ENDED', 'The tracking has ended and takes no more readings'],
  authority_ended: ['conflict', 'AUTHORITY_ENDED', 'The tracking authority is no longer live'],
  invalid_point: [
    'invalid',
    'INVALID_POINT',
    'A reading cannot be from before the tracking began or from the future',
  ],
}
export const createTrackingRefusal = (o: string) => new DomainError(...CREATE_TRACKING_REFUSALS[o])
export const endTrackingRefusal = (o: string) => new DomainError(...END_TRACKING_REFUSALS[o])
export const positionsRefusal = (o: string) => new DomainError(...POSITIONS_REFUSALS[o])
