import { createHash, randomUUID } from 'node:crypto'
import { newToken, tokenHash } from '../../domain/rules/credentials.rules'
import type { CodeSender } from '../ports/code-sender.port'
import { DomainError } from '../../../../shared/errors'
import { RecoveryPort } from '../ports/recover.port'
export class Recover {
  constructor(
    private readonly store: RecoveryPort,
    private readonly sender: CodeSender,
    private readonly minutes = 15,
    private readonly now: () => number = Date.now,
  ) {}
  async execute(input: { login: string }, ctx: { key: string; correlation: string }) {
    let ok: boolean
    try {
      ok = await this.store.allowed(input.login)
    } catch {
      throw new DomainError('unavailable', 'THROTTLE_UNAVAILABLE', 'Try again later')
    }
    if (!ok) throw new DomainError('limited', 'TOO_MANY_ATTEMPTS', 'Try again later')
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
      throw new DomainError(
        'conflict',
        'IDEMPOTENCY_CONFLICT',
        'This request key was already used. Use a new key',
      )
    return out.receipt
  }
}
