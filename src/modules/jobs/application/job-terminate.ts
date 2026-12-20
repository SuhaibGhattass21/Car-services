import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import type { Termination } from '../domain/job-terminate'
import type { JobReach } from './jobs'

export type TerminateRefusal = 'conflict' | 'not_found' | 'stale' | 'not_terminable'
export type TerminateOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: TerminateRefusal }
export interface JobTerminations {
  terminate(i: {
    id: string
    version: number
    value: Termination
    principal: string
    reach: JobReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<TerminateOutcome>
}
const REFUSALS: Record<TerminateRefusal, [404 | 409 | 412, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Job not found'],
  stale: [412, 'STALE_VERSION', 'The job changed since you read it'],
  not_terminable: [409, 'NOT_TERMINABLE', 'Only a confirmed or active job can be terminated'],
}
/** Operations stops a job before it is ready. Planned work and open quotes end, and the rest is left for Finance and custody. */
export class JobTerminateService {
  constructor(
    private readonly store: JobTerminations,
    private readonly auth: Authorizer,
  ) {}
  async terminate(
    actor: Actor,
    id: string,
    version: number,
    v: Termination,
    ctx: { key: string; correlation: string },
  ) {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, 'post_jobs_id_terminate')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!reach.all && !reach.department && !reach.assigned)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    const out = await this.store.terminate({
      id,
      version,
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_jobs_id_terminate', actor.principal, id, String(version), v.reason].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
