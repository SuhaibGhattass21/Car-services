import { createHash, randomUUID } from 'node:crypto'
import { newToken, tokenHash } from '../domain/credentials'
import type { CodeSender } from './activate-staff'
import { Denied } from '../../../shared/errors'

export type RecoveryReceipt = { id: string; version: number; state: string; correlation: string }
export interface Recoveries {
  /** Counts recovery requests per login, known or not. False once the window limit is reached. */
  allowed(login: string): Promise<boolean>
  request(i: {
    login: string
    key: string
    requestHash: string
    /** Saved as the outcome of this key, so it is built before the account is looked up. */
    receipt: RecoveryReceipt
    recovery: { digest: string; expires: Date }
    deliver: (phone: string) => Promise<void>
    correlation: string
  }): Promise<{ outcome: 'issued' | 'replay' | 'conflict'; receipt: RecoveryReceipt }>
}
/**
 * Starts password recovery for a staff account. A one-time recovery secret goes to the verified phone on file.
 * The reply is identical whether or not the login exists, so it cannot be used to find accounts.
 */
export class Recover {
  constructor(
    private readonly store: Recoveries,
    private readonly sender: CodeSender,
    private readonly minutes = 15,
    private readonly now: () => number = Date.now,
  ) {}
  async execute(input: { login: string }, ctx: { key: string; correlation: string }) {
    let ok: boolean
    try {
      ok = await this.store.allowed(input.login)
    } catch {
      throw new Denied(503, 'THROTTLE_UNAVAILABLE', 'Try again later')
    }
    if (!ok) throw new Denied(429, 'TOO_MANY_ATTEMPTS', 'Try again later')
    const secret = newToken()
    const out = await this.store.request({
      login: input.login,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update('post_auth_recover\n' + input.login)
        .digest('hex'),
      receipt: { id: randomUUID(), version: 1, state: 'requested', correlation: ctx.correlation },
      recovery: { digest: tokenHash(secret), expires: new Date(this.now() + this.minutes * 60000) },
      deliver: (phone) => this.sender.send(phone, secret),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'conflict')
      throw new Denied(409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used. Use a new key')
    return out.receipt
  }
}
