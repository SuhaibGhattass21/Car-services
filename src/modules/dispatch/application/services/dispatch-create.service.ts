import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { createDispatchRefusal } from '../../domain/errors/dispatch.errors'
import type { NewDispatch } from '../../domain/rules/dispatch-create.rules'
import type { DispatchCreatePort } from '../ports/dispatch-create.port'

/** Operations sends a local, qualified, on-shift team to a job. */
export class DispatchCreateService {
  constructor(
    private readonly store: DispatchCreatePort,
    private readonly auth: Authorizer,
  ) {}
  async create(
    actor: Actor,
    job: string,
    version: number,
    v: NewDispatch,
    ctx: { key: string; correlation: string },
  ) {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, 'post_jobs_id_dispatch')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
    const out = await this.store.create({
      job,
      version,
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(
          ['post_jobs_id_dispatch', actor.principal, job, String(version), JSON.stringify(v)].join('\n'),
        )
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw createDispatchRefusal(out.outcome)
  }
}
