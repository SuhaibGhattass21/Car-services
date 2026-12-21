import { openJobHoldRefusal } from '../../domain/errors/jobs.errors'
import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { JobHoldOpenPort } from '../ports/open-job-hold.port'
/** A department places an independent blocker on a job, or on one of its work orders. */
export class JobHoldOpenService {
  constructor(
    private readonly store: JobHoldOpenPort,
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
    if (!reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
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
    throw openJobHoldRefusal(out.outcome)
  }
}
