import { createHash } from 'node:crypto'
import type { Actor } from '../../../shared/actor'
import { Denied } from '../../../shared/errors'

export type SessionRevoked =
  | { status: 'revoked'; version: number; related: string[] }
  | { status: 'not_found' }
  | { status: 'stale' }
  | { status: 'replay' }
export interface SessionRevocations {
  revoke(i: {
    principal: string
    target: string
    version: number
    key: string
    requestHash: string
    correlation: string
  }): Promise<SessionRevoked>
}
/** Revokes one of the caller's own sessions and the push registrations bound to it. */
export class RevokeSession {
  constructor(private readonly store: SessionRevocations) {}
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
    if (out.status === 'not_found') throw new Denied(404, 'NOT_FOUND', 'Session not found')
    if (out.status === 'stale')
      throw new Denied(412, 'STALE_VERSION', 'The session changed. Reload it and try again')
    if (out.status === 'replay')
      throw new Denied(409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used. Use a new key')
    return {
      id: input.id,
      version: out.version,
      state: 'revoked' as const,
      correlation: ctx.correlation,
      related: out.related.length ? out.related : undefined,
    }
  }
}
