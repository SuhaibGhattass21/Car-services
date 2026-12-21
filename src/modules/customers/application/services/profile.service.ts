import { ProfileNotFound } from '../../domain/errors/customers.errors'
import { profileRefusal } from '../../domain/errors/customers.errors'
import { createHash } from 'node:crypto'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import type { ProfilePatch } from '../../domain/rules/profile.rules'
import { ProfilePort } from '../ports/profile.port'
/** A customer's own name and email. The phone changes only through its own re-verification. */
export class ProfileService {
  constructor(private readonly store: ProfilePort) {}
  private customer(actor: Actor) {
    if (actor.kind !== 'customer') throw new RoleDenied()
  }
  async read(actor: Actor) {
    this.customer(actor)
    const p = await this.store.find(actor.principal)
    if (!p) throw new ProfileNotFound()
    return p
  }
  async patch(
    actor: Actor,
    v: ProfilePatch,
    version: number | undefined,
    ctx: { key: string; correlation: string },
  ) {
    this.customer(actor)
    const out = await this.store.patch({
      value: v,
      version,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(
          ['patch_me_profile', actor.principal, String(version ?? ''), JSON.stringify(v)].join('\n'),
        )
        .digest('hex'),
      actor: actor.principal,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw profileRefusal(out.outcome)
  }
}
