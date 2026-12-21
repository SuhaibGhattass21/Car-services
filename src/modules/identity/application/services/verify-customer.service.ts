import { createHash } from 'node:crypto'
import { codeDigest, newToken, sameDigest, tokenHash } from '../../domain/rules/credentials.rules'
import { DomainError } from '../../../../shared/errors'
import type { Actor } from '../../../../shared/actor'
import { CustomerVerificationPort } from '../ports/verify-customer.port'
/** Consumes a login or register code once, creates the customer when registering, binds the guest requests on the same verified phone and rotates the session. */
export class VerifyCustomer {
  constructor(
    private readonly store: CustomerVerificationPort,
    private readonly ttlMinutes: number,
    private readonly now: () => number = Date.now,
  ) {}
  async execute(
    input: { challenge: string; code: string; fullName?: string },
    ctx: { key: string; device: string; correlation: string; current?: Actor; withToken: boolean },
  ) {
    const token = newToken()
    const expires = new Date(this.now() + this.ttlMinutes * 60000)
    const out = await this.store.verify({
      challenge: input.challenge,
      fullName: input.fullName,
      key: ctx.key,
      // The code never reaches replay history. The key binds to the challenge only.
      requestHash: createHash('sha256')
        .update('post_auth_verify\n' + input.challenge)
        .digest('hex'),
      matches: (id, stored) => sameDigest(codeDigest(id, input.code), stored),
      session: { hash: tokenHash(token), device: ctx.device, expires },
      current: ctx.current,
      correlation: ctx.correlation,
    })
    if (out.status === 'invalid')
      throw new DomainError('unauthenticated', 'INVALID_CODE', 'The code is invalid or expired')
    if (out.status === 'replay')
      throw new DomainError(
        'conflict',
        'IDEMPOTENCY_CONFLICT',
        'This request key was already used. Use a new key',
      )
    if (out.status === 'taken')
      throw new DomainError(
        'conflict',
        'PHONE_REGISTERED',
        'This phone is already registered. Sign in instead',
      )
    if (out.status === 'name_required')
      throw new DomainError('invalid', 'FULL_NAME_REQUIRED', 'Full name is required to register')
    return { token, expires_at: expires.toISOString(), withToken: ctx.withToken }
  }
}
