import { createHash } from 'node:crypto'
import { newToken, tokenHash } from '../domain/rules/credentials.rules'
import type { NewIdentity } from '../domain/identity'
import { requireScope, type Authorizer } from '../../../shared/authorizer'
import type { Receipt } from '../../../shared/receipt'
import type { Actor } from '../../../shared/actor'
import { Denied } from '../../../shared/errors'

/** Delivers an activation invitation to an email address. A real provider is added when one is approved. */
export interface InvitationSender {
  send(email: string, token: string): Promise<void>
}
export class UnavailableInvitations implements InvitationSender {
  async send(): Promise<never> {
    throw new Denied(503, 'DELIVERY_UNAVAILABLE', 'Invitation delivery is not available')
  }
}
export type IdentityOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome: 'conflict' | 'duplicate' | 'not_found' | 'stale' | 'invalid_state' | 'self_disable'
    }
export interface Identities {
  create(i: {
    value: NewIdentity
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    invitation: { digest: string; expires: Date }
    deliver: () => Promise<void>
    actor: string
    correlation: string
  }): Promise<IdentityOutcome>
  disable(i: {
    id: string
    version: number
    reason: string
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<IdentityOutcome>
}
const REFUSALS: Record<string, [404 | 409 | 412 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  duplicate: [409, 'DUPLICATE_IDENTITY', 'That login or email is already in use'],
  not_found: [404, 'NOT_FOUND', 'Identity not found'],
  stale: [412, 'STALE_VERSION', 'The identity changed. Reload it and try again'],
  invalid_state: [409, 'INVALID_STATE', 'The identity is already disabled'],
  self_disable: [422, 'SELF_DISABLE', 'You cannot disable your own identity'],
}
const sha = (parts: unknown[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
const refuse = (o: IdentityOutcome): never => {
  const [status, code, message] = REFUSALS[o.outcome]
  throw new Denied(status, code, message)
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
          if (e instanceof Denied) throw e
          throw new Denied(503, 'DELIVERY_UNAVAILABLE', 'Invitation delivery is not available')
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
