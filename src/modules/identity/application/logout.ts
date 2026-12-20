import { createHash } from 'node:crypto'
import type { Actor } from '../../../shared/actor'
import { Denied } from '../../../shared/errors'

export type Receipt = { id: string; version: number; state: 'revoked'; correlation: string }
export type RevokeResult =
  { status: 'revoked'; version: number } | { status: 'replay' } | { status: 'gone' }
export interface Revocations {
  revoke(i: {
    session: string
    principal: string
    key: string
    requestHash: string
    correlation: string
  }): Promise<RevokeResult>
}
/** Revokes the caller's own session. Other sessions of the same account are untouched. */
export class Logout {
  constructor(private readonly store: Revocations) {}
  async execute(actor: Actor, ctx: { key: string; correlation: string }): Promise<Receipt> {
    const out = await this.store.revoke({
      session: actor.session,
      principal: actor.principal,
      key: ctx.key,
      requestHash: createHash('sha256').update(actor.session).digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.status === 'replay')
      throw new Denied(409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used. Use a new key')
    if (out.status === 'gone') throw new Denied(401, 'SESSION_REQUIRED', 'Sign in again')
    return { id: actor.session, version: out.version, state: 'revoked', correlation: ctx.correlation }
  }
}
