import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { jobCustodyRefusal } from '../../domain/errors/custody.errors'
import type { JobCustody } from '../../domain/rules/job-custody.rules'
import type { JobCustodyPort } from '../ports/job-custody.port'

/** Operations or the driver ties a job to the vehicle's custody chain, reusing a live one. */
export class JobCustodyService {
  constructor(
    private readonly store: JobCustodyPort,
    private readonly auth: Authorizer,
  ) {}
  async attach(
    actor: Actor,
    job: string,
    version: number,
    v: JobCustody,
    ctx: { key: string; correlation: string },
  ) {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, 'post_jobs_id_custody')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
    const out = await this.store.attach({
      job,
      version,
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_jobs_id_custody', actor.principal, job, String(version), v.vehicle].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw jobCustodyRefusal(out.outcome)
  }
}
