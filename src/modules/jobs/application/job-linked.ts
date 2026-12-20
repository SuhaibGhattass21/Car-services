import { createHash, randomUUID } from 'node:crypto'
import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import type { NewLinked } from '../domain/job-linked'
import type { JobReach } from './jobs'

export type LinkedRefusal =
  'conflict' | 'not_found' | 'job_closed' | 'invalid_service' | 'duplicate_service'
export type LinkedOutcome = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: LinkedRefusal }
export interface LinkedRequests {
  create(i: {
    job: string
    id: string
    value: NewLinked
    principal: string
    reach: JobReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<LinkedOutcome>
}
const REFUSALS: Record<LinkedRefusal, [404 | 409 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Job not found'],
  job_closed: [409, 'JOB_CLOSED', 'The job is already closed or terminated'],
  invalid_service: [422, 'INVALID_SERVICES', 'Choose services that are offered'],
  duplicate_service: [422, 'DUPLICATE_SERVICE', 'A chosen service is already on the original request'],
}
/** A later, distinct service on the same vehicle becomes a linked request with its own commercials. */
export class LinkedRequestService {
  constructor(
    private readonly store: LinkedRequests,
    private readonly auth: Authorizer,
  ) {}
  async create(actor: Actor, job: string, v: NewLinked, ctx: { key: string; correlation: string }) {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, 'post_jobs_id_linked')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!reach.all && !reach.department && !reach.assigned)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    const out = await this.store.create({
      job,
      id: randomUUID(),
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_jobs_id_linked', actor.principal, job, JSON.stringify(v)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
