import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import type { JobReach } from './jobs'

export type OpenHoldRefusal = 'conflict' | 'not_found' | 'job_closed' | 'invalid_work' | 'hold_exists'
export type OpenHoldOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: OpenHoldRefusal }
export interface JobHoldOpener {
  open(i: {
    job: string
    value: { reason: string; next_action: string; work?: string }
    principal: string
    reach: JobReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<OpenHoldOutcome>
}
const REFUSALS: Record<OpenHoldRefusal, [404 | 409 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Job not found'],
  job_closed: [409, 'JOB_CLOSED', 'The job is already closed or terminated'],
  invalid_work: [422, 'INVALID_WORK', 'Choose open work on this job'],
  hold_exists: [409, 'HOLD_EXISTS', 'Your department already holds this'],
}
/** A department places an independent blocker on a job, or on one of its work orders. */
export class JobHoldOpenService {
  constructor(
    private readonly store: JobHoldOpener,
    private readonly auth: Authorizer,
  ) {}
  async open(
    actor: Actor,
    job: string,
    value: { reason: string; next_action: string; work?: string },
    ctx: { key: string; correlation: string },
  ) {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, 'post_jobs_id_hold')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!reach.all && !reach.department && !reach.assigned)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    const out = await this.store.open({
      job,
      value,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_jobs_id_hold', actor.principal, job, JSON.stringify(value)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
