import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import type { JobReach } from './jobs'

export type ReopenRefusal =
  | 'conflict'
  | 'not_found'
  | 'not_closed'
  | 'exception_missing'
  | 'exception_mismatch'
  | 'exception_not_applied'
  | 'exception_used'
  | 'stale_revision'
export type ReopenOutcome = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: ReopenRefusal }
export interface JobReopener {
  reopen(i: {
    job: string
    exception: string
    principal: string
    reach: JobReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<ReopenOutcome>
}
const REFUSALS: Record<ReopenRefusal, [404 | 409 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Job not found'],
  not_closed: [409, 'NOT_CLOSED', 'Only a closed job can be reopened'],
  exception_missing: [422, 'EXCEPTION_NOT_FOUND', 'The authorization record does not exist'],
  exception_mismatch: [422, 'EXCEPTION_MISMATCH', 'The authorization is not for reopening this job'],
  exception_not_applied: [422, 'EXCEPTION_NOT_APPLIED', 'The authorization has not been applied'],
  exception_used: [409, 'EXCEPTION_USED', 'This authorization was already used'],
  stale_revision: [409, 'STALE_REVISION', 'The job changed after the authorization was requested'],
}
/** Reopening a closed job needs an applied authorization. The closing snapshot stays in the audit trail. */
export class JobReopenService {
  constructor(
    private readonly store: JobReopener,
    private readonly auth: Authorizer,
  ) {}
  async reopen(actor: Actor, job: string, exception: string, ctx: { key: string; correlation: string }) {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, 'post_jobs_id_reopen')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!reach.all && !reach.department && !reach.assigned)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    const out = await this.store.reopen({
      job,
      exception,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_jobs_id_reopen', actor.principal, job, exception].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
