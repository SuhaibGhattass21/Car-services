import type { ExportFilters } from '../../domain/rules/export.rules'

/** A queued export taken by a worker, with the staff member who asked for it. */
export type ExportClaim = {
  id: string
  version: number
  report: string
  format: string
  filters: ExportFilters
  staff: string
  principal: string
}
/** What was stored for a finished export. */
export type ExportFile = { key: string; media_type: string; bytes: number; checksum: string }
/** Why an export did not finish. A fixed code only: raw errors never reach the record. */
export type ExportFailure =
  'requester_inactive' | 'permission_revoked' | 'too_large' | 'storage_unavailable' | 'error'

/** The worker's view of export jobs. The database is the queue, so a crash loses nothing. */
export interface ExportJobPort {
  /** Takes the oldest queued export for this worker alone, or null when there is none. */
  claimNext(): Promise<ExportClaim | null>
  /** Whether the requester is still an active staff member with an active account. */
  requesterActive(staff: string): Promise<boolean>
  /** Publishes the stored file; false when the export is no longer this worker's to finish. */
  finish(claim: ExportClaim, file: ExportFile, ttlHours: number): Promise<boolean>
  fail(claim: ExportClaim, reason: ExportFailure): Promise<void>
  /** Returns exports a crashed worker left running to the queue. */
  requeueStale(minutes: number): Promise<number>
  /** Ends the download window of exports past their time. */
  expireDue(): Promise<number>
}
