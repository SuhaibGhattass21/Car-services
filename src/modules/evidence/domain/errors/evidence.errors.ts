import { DomainError, type ErrorKind } from '../../../../shared/errors'

export const ATTACHMENT_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Not found'],
  bad_asset: ['invalid', 'INVALID_ASSET', 'The file must be clean and uploaded by you'],
  duplicate: ['conflict', 'DUPLICATE_ATTACHMENT', 'This file is already attached for that purpose'],
}
/** Typed refusal for a store outcome. */
export const attachmentRefusal = (outcome: string) => new DomainError(...ATTACHMENT_REFUSALS[outcome])

export const FILE_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'File not found'],
  invalid_state: ['conflict', 'INVALID_STATE', 'The file is not waiting for an upload'],
  bad_previous: ['invalid', 'INVALID_PREVIOUS', 'The earlier revision must be your own uploaded file'],
  too_many: ['limited', 'TOO_MANY_UPLOADS', 'Finish or wait for your open uploads first'],
  restricted: ['forbidden', 'FILE_RESTRICTED', 'This upload is not allowed here'],
  not_clean: ['invalid', 'NOT_CLEAN', 'The file has not passed its safety check'],
}
/** Typed refusal for a store outcome. */
export const fileRefusal = (outcome: string) => new DomainError(...FILE_REFUSALS[outcome])

export const SYNC_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Staff record not found'],
}
/** Typed refusal for a store outcome. */
export const syncRefusal = (outcome: string) => new DomainError(...SYNC_REFUSALS[outcome])

export class AttachmentNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Attachment not found')
  }
}

export class AuditEventNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Audit event not found')
  }
}

export class FileNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'File not found')
  }
}

export class RecordNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Record not found')
  }
}

export const EXPORT_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_staff: ['forbidden', 'ROLE_DENIED', 'Only a staff member can export'],
}
export class ExportNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Export not found')
  }
}

export const DEVICE_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Device not found'],
  revoked: ['conflict', 'ALREADY_REVOKED', 'This device is already unregistered'],
}

export const MILESTONE_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Job not found'],
  not_staff: ['forbidden', 'ROLE_DENIED', 'Only a staff member can publish'],
  terminated: ['conflict', 'JOB_TERMINATED', 'A terminated job takes no new milestone'],
  published: ['conflict', 'ALREADY_PUBLISHED', 'This milestone was already published for the job'],
  eta_past: ['invalid', 'ETA_IN_PAST', 'The estimated time cannot be in the past'],
  bad_asset: ['invalid', 'INVALID_ASSET', 'Evidence must be clean files uploaded by you'],
}

export class JobNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Job not found')
  }
}

export const NOTIFICATION_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: [
    'conflict',
    'IDEMPOTENCY_CONFLICT',
    'This request key was already used with different content',
  ],
  not_found: ['not_found', 'NOT_FOUND', 'Notification not found'],
}

export class ReportNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Report not found')
  }
}
