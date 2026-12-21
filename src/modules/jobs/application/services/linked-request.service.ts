import { linkedRequestRefusal } from '../../domain/errors/jobs.errors'
import { createHash, randomUUID } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import type { NewLinked } from '../../domain/rules/job-linked.rules'
import { LinkedRequestPort } from '../ports/linked-request.port'
/** A later, distinct service on the same vehicle becomes a linked request with its own commercials. */
export class LinkedRequestService {
  constructor(
    private readonly store: LinkedRequestPort,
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
    if (!reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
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
    throw linkedRequestRefusal(out.outcome)
  }
}
