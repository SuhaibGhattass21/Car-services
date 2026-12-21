import { createHash } from 'node:crypto'
import type { Actor } from '../../../../shared/actor'
import { DomainError } from '../../../../shared/errors'
import { Receipt, RevocationPort } from '../ports/logout.port'
/** Revokes the caller's own session. Other sessions of the same account are untouched. */
export class Logout {
  constructor(private readonly store: RevocationPort) {}
  async execute(actor: Actor, ctx: { key: string; correlation: string }): Promise<Receipt> {
    const out = await this.store.revoke({
      session: actor.session,
      principal: actor.principal,
      key: ctx.key,
      requestHash: createHash('sha256').update(actor.session).digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.status === 'replay')
      throw new DomainError(
        'conflict',
        'IDEMPOTENCY_CONFLICT',
        'This request key was already used. Use a new key',
      )
    if (out.status === 'gone')
      throw new DomainError('unauthenticated', 'SESSION_REQUIRED', 'Sign in again')
    return { id: actor.session, version: out.version, state: 'revoked', correlation: ctx.correlation }
  }
}
