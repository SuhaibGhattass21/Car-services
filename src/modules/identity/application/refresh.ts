import { createHash } from 'node:crypto'
import { newToken, tokenHash } from '../domain/credentials'
import { Denied } from '../../../shared/errors'
import type { Actor } from '../../../shared/actor'

export type Rotated = 'rotated' | 'replay' | 'gone'
export interface Rotations {
  rotate(i: {
    session: string
    principal: string
    key: string
    requestHash: string
    hash: string
    expires: Date
    correlation: string
  }): Promise<Rotated>
}
/** Replaces the caller's session with a new one for the same account. The old token stops working at once. */
export class Refresh {
  constructor(
    private readonly store: Rotations,
    private readonly ttlMinutes: number,
    private readonly now: () => number = Date.now,
  ) {}
  async execute(actor: Actor, ctx: { key: string; correlation: string }) {
    const token = newToken()
    const expires = new Date(this.now() + this.ttlMinutes * 60000)
    const out = await this.store.rotate({
      session: actor.session,
      principal: actor.principal,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update('post_auth_refresh\n' + actor.session)
        .digest('hex'),
      hash: tokenHash(token),
      expires,
      correlation: ctx.correlation,
    })
    if (out === 'replay')
      throw new Denied(409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used. Use a new key')
    if (out === 'gone') throw new Denied(401, 'SESSION_REQUIRED', 'Sign in again')
    return { token, expires_at: expires.toISOString() }
  }
}
