import { DeletionNotFound } from '../../domain/errors/customers.errors'
import { deletionRefusal } from '../../domain/errors/customers.errors'
import { createHash } from 'node:crypto'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import type { DeletionRequest } from '../../domain/rules/deletion.rules'
import { DeletionPort } from '../ports/deletion.port'
/** A customer asks to close their account. Only an administrative review can act on it. */
export class DeletionService {
  constructor(private readonly store: DeletionPort) {}
  private customer(actor: Actor) {
    if (actor.kind !== 'customer') throw new RoleDenied()
  }
  async current(actor: Actor) {
    this.customer(actor)
    const d = await this.store.current(actor.principal)
    if (!d) throw new DeletionNotFound()
    return d
  }
  async request(
    actor: Actor,
    v: DeletionRequest,
    ctx: { key: string; id: string; correlation: string },
  ) {
    this.customer(actor)
    const out = await this.store.request({
      value: v,
      id: ctx.id,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_me_deletion', actor.principal, JSON.stringify(v)].join('\n'))
        .digest('hex'),
      actor: actor.principal,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw deletionRefusal(out.outcome)
  }
}
