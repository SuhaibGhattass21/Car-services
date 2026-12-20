import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import type { Reclassification } from '../domain/job-reclassify'
import type { JobReach } from './jobs'

export type ReclassifyRefusal =
  | 'conflict'
  | 'not_found'
  | 'job_closed'
  | 'invalid_item'
  | 'invalid_service'
  | 'same_service'
  | 'duplicate_service'
  | 'work_started'
  | 'quote_locked'
export type ReclassifyOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: ReclassifyRefusal }
export interface Reclassifier {
  reclassify(i: {
    job: string
    value: Reclassification
    principal: string
    reach: JobReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<ReclassifyOutcome>
}
const REFUSALS: Record<ReclassifyRefusal, [404 | 409 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Job not found'],
  job_closed: [409, 'JOB_CLOSED', 'The job is already closed or terminated'],
  invalid_item: [422, 'INVALID_ITEM', 'Choose an item on this job'],
  invalid_service: [422, 'INVALID_SERVICES', 'Choose a service that is offered'],
  same_service: [422, 'SAME_SERVICE', 'The item already has this service'],
  duplicate_service: [422, 'DUPLICATE_SERVICE', 'The request already has this service'],
  work_started: [409, 'WORK_STARTED', 'Work on this item has already started'],
  quote_locked: [409, 'QUOTE_LOCKED', 'An approved or accepted quote covers this item'],
}
/** Operations changes the service of one item. The request stays the same, the history is kept and affected quotes are reopened. */
export class ReclassifyService {
  constructor(
    private readonly store: Reclassifier,
    private readonly auth: Authorizer,
  ) {}
  async reclassify(
    actor: Actor,
    job: string,
    v: Reclassification,
    ctx: { key: string; correlation: string },
  ) {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, 'post_jobs_id_reclassify')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!reach.all && !reach.department && !reach.assigned)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    const out = await this.store.reclassify({
      job,
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_jobs_id_reclassify', actor.principal, job, JSON.stringify(v)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
