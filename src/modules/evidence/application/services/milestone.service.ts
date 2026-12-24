import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { DomainError, RoleDenied } from '../../../../shared/errors'
import { MILESTONE_REFUSALS } from '../../domain/errors/evidence.errors'
import type { NewMilestone } from '../../domain/rules/milestone.rules'
import type { MilestonePort } from '../ports/milestone.port'

/** Assigned Operations staff approve and publish a customer-safe milestone; the notification follows once. */
export class MilestoneService {
  constructor(
    private readonly store: MilestonePort,
    private readonly auth: Authorizer,
  ) {}
  async publish(
    actor: Actor,
    id: string,
    job: string,
    v: NewMilestone,
    ctx: { key: string; correlation: string },
  ) {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, 'post_jobs_id_milestones')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
    const out = await this.store.publish({
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_jobs_id_milestones', actor.principal, job, JSON.stringify(v)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
      id,
      job,
      value: v,
    })
    if (out.outcome === 'done' || out.outcome === 'replay')
      return (out as unknown as { receipt: { version: number } }).receipt
    throw new DomainError(...MILESTONE_REFUSALS[out.outcome])
  }
}
