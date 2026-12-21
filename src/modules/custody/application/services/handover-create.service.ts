import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { createHandoverRefusal } from '../../domain/errors/custody.errors'
import type { NewHandover } from '../../domain/rules/handover-create.rules'
import type { HandoverCreatePort } from '../ports/handover-create.port'

/** A driver, engineer or Operations drafts the packet for a transfer of the vehicle. */
export class HandoverCreateService {
  constructor(
    private readonly store: HandoverCreatePort,
    private readonly auth: Authorizer,
  ) {}
  async create(
    actor: Actor,
    custody: string,
    version: number,
    v: NewHandover,
    ctx: { key: string; correlation: string },
  ) {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, 'post_custodies_id_handovers')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
    const out = await this.store.create({
      custody,
      version,
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(
          [
            'post_custodies_id_handovers',
            actor.principal,
            custody,
            String(version),
            JSON.stringify(v),
          ].join('\n'),
        )
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw createHandoverRefusal(out.outcome)
  }
}
