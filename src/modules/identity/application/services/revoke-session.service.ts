import { SessionNotFound } from '../../domain/errors/identity.errors'
import { createHash } from 'node:crypto'
import type { Actor } from '../../../../shared/actor'
import { DomainError } from '../../../../shared/errors'
import { SessionRevocationPort } from '../ports/revoke-session.port'
/** Revokes one of the caller's own sessions and the push registrations bound to it. */
export class RevokeSession {
  constructor(private readonly store: SessionRevocationPort) {}
  async execute(
    actor: Actor,
    input: { id: string; version: number },
    ctx: { key: string; correlation: string },
  ) {
    const out = await this.store.revoke({
      principal: actor.principal,
      target: input.id,
      version: input.version,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(`post_auth_sessions_id_revoke\n${input.id}\n${input.version}`)
        .digest('hex'),
      correlation: ctx.correlation,
    })
    // Another account's session and a missing one look the same.
    if (out.status === 'not_found') throw new SessionNotFound()
    if (out.status === 'stale')
      throw new DomainError('stale', 'STALE_VERSION', 'The session changed. Reload it and try again')
    if (out.status === 'replay')
      throw new DomainError(
        'conflict',
        'IDEMPOTENCY_CONFLICT',
        'This request key was already used. Use a new key',
      )
    return {
      id: input.id,
      version: out.version,
      state: 'revoked' as const,
      correlation: ctx.correlation,
      related: out.related.length ? out.related : undefined,
    }
  }
}
