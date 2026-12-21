import { reclassifyJobRefusal } from '../../domain/errors/jobs.errors'
import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import type { Reclassification } from '../../domain/rules/job-reclassify.rules'
import { ReclassifyPort } from '../ports/reclassify-job.port'
/** Operations changes the service of one item. The request stays the same, the history is kept and affected quotes are reopened. */
export class ReclassifyService {
  constructor(
    private readonly store: ReclassifyPort,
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
    if (!reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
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
    throw reclassifyJobRefusal(out.outcome)
  }
}
