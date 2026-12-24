import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import {
  EXPORT_MEDIA,
  EXPORT_STALE_MINUTES,
  EXPORT_TTL_HOURS,
  exportDocument,
} from '../../domain/rules/export-file.rules'
import { EXPORT_REPORTS } from '../../domain/rules/export.rules'
import type { ExportClaim, ExportFailure, ExportJobPort } from '../ports/export-job.port'
import { ExportTooLarge, type ExportReach, type ExportSource } from '../ports/export-source.port'
import type { ReportFile } from '../ports/report-file.port'
import type { ObjectStorage } from '../ports/storage.port'

/** What one pass of the worker did. */
export type ExportRun = { done: number; failed: number; requeued: number; expired: number }
/** Exports a pass takes at most, so one pass cannot run for long. */
const PER_PASS = 20

/**
 * Turns queued export requests into private files. The requester's rights are checked when the work
 * starts and again just before the file is published, and the file stays tied to them: a download is
 * checked once more when it is asked for.
 */
export class ExportWorkerService {
  constructor(
    private readonly jobs: ExportJobPort,
    private readonly source: ExportSource,
    private readonly files: ReportFile,
    private readonly storage: ObjectStorage,
    private readonly auth: Authorizer,
  ) {}
  /** The rights an export of this report needs right now, or null when the requester lacks them. */
  private async reach(claim: ExportClaim): Promise<ExportReach | null> {
    if (!(await this.jobs.requesterActive(claim.staff))) return null
    if (!(await this.auth.scopes(claim.principal, 'post_exports')).length) return null
    const read: Scope[] = await this.auth.scopes(claim.principal, EXPORT_REPORTS[claim.report])
    if (!read.length) return null
    return {
      all: read.includes('organization'),
      department: read.includes('department'),
      assigned: read.includes('own') || read.includes('assigned'),
    }
  }
  private async build(claim: ExportClaim): Promise<ExportFailure | null> {
    const reach = await this.reach(claim)
    if (!reach)
      return (await this.jobs.requesterActive(claim.staff)) ? 'permission_revoked' : 'requester_inactive'
    let rows
    try {
      rows = await this.source.rows(claim.report, claim.filters, claim.principal, reach)
    } catch (e) {
      return e instanceof ExportTooLarge ? 'too_large' : 'error'
    }
    const media = EXPORT_MEDIA[claim.format]
    const body = this.files.render(claim.format, exportDocument(claim.report, rows))
    // The rights are checked again after the data is read and before anything is published.
    if (!(await this.reach(claim))) return 'permission_revoked'
    const key = `exports/${claim.id}.${media.ext}`
    try {
      await this.storage.put({ key, media_type: media.type, body })
    } catch {
      return 'storage_unavailable'
    }
    const checksum = createHash('sha256').update(body).digest('hex')
    const done = await this.jobs.finish(
      claim,
      { key, media_type: media.type, bytes: body.length, checksum },
      EXPORT_TTL_HOURS,
    )
    // Not ours any more (taken over after a long stall): nothing more to record.
    return done ? null : 'error'
  }
  async runOnce(): Promise<ExportRun> {
    const run: ExportRun = { done: 0, failed: 0, requeued: 0, expired: 0 }
    run.requeued = await this.jobs.requeueStale(EXPORT_STALE_MINUTES)
    run.expired = await this.jobs.expireDue()
    for (let i = 0; i < PER_PASS; i++) {
      const claim = await this.jobs.claimNext()
      if (!claim) break
      let failure: ExportFailure | null
      try {
        failure = await this.build(claim)
      } catch {
        failure = 'error'
      }
      if (failure) {
        await this.jobs.fail(claim, failure)
        run.failed++
      } else run.done++
    }
    return run
  }
}
