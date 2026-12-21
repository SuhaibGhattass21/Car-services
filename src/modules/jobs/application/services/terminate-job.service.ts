import { terminateJobRefusal } from '../../domain/errors/jobs.errors'
import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import type { Termination } from '../../domain/rules/job-terminate.rules'
import { JobTerminationPort } from '../ports/terminate-job.port'
/** Operations stops a job before it is ready. Planned work and open quotes end, and the rest is left for Finance and custody. */
export class JobTerminateService {
  constructor(
    private readonly store: JobTerminationPort,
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
    if (!reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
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
    throw terminateJobRefusal(out.outcome)
  }
}
