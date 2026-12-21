import { identityRefusal } from '../../domain/errors/identity.errors'
import { createHash } from 'node:crypto'
import { newToken, tokenHash } from '../../domain/rules/credentials.rules'
import { invitationsOff, type InvitationSender } from '../ports/invitation-sender.port'
import type { NewIdentity } from '../../domain/rules/identity.rules'
import { requireScope, type Authorizer } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { DomainError } from '../../../../shared/errors'
import { IdentityOutcome, Identities } from '../ports/identity.port'
const sha = (parts: unknown[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
const refuse = (o: IdentityOutcome): never => {
  throw identityRefusal(o.outcome)
}

/** Identity administration: creates inactive staff or contractor identities and disables them. */
export class IdentityService {
  constructor(
    private readonly store: Identities,
    private readonly auth: Authorizer,
    private readonly sender: InvitationSender,
    private readonly invitationDays = 7,
    private readonly now: () => number = Date.now,
  ) {}
  async create(actor: Actor, value: NewIdentity, ctx: { key: string; id: string; correlation: string }) {
    await requireScope(this.auth, actor, 'post_identities', 'organization')
    const token = newToken()
    const out = await this.store.create({
      value,
      id: ctx.id,
      key: ctx.key,
      // The invitation token is random per attempt and never part of the replay hash.
      requestHash: sha(['post_identities', value.login, value.email, value.kind]),
      receipt: { id: ctx.id, version: 1, state: 'pending', correlation: ctx.correlation },
      invitation: {
        digest: tokenHash(token),
        expires: new Date(this.now() + this.invitationDays * 86400000),
      },
      deliver: async () => {
        try {
          await this.sender.send(value.email, token)
        } catch (e) {
          if (e instanceof DomainError) throw e
          throw invitationsOff()
        }
      },
      actor: actor.principal,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    return refuse(out)
  }
  async disable(
    actor: Actor,
    id: string,
    version: number,
    value: { reason: string },
    ctx: { key: string; correlation: string },
  ) {
    await requireScope(this.auth, actor, 'post_identities_id_disable', 'organization')
    const out = await this.store.disable({
      id,
      version,
      reason: value.reason,
      key: ctx.key,
      requestHash: sha(['post_identities_id_disable', id, version, value.reason]),
      actor: actor.principal,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    return refuse(out)
  }
}
