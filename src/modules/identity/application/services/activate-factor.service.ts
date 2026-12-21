import { codeDigest, sameDigest, tokenHash } from '../../domain/rules/credentials.rules'
import { DomainError } from '../../../../shared/errors'
import { FactorPort } from '../ports/activate-factor.port'
/** Consumes the enrollment credential and its phone code, then activates the staff identity. */
export class ActivateFactor {
  constructor(private readonly store: FactorPort) {}
  async execute(input: { enrollment: string; code: string }, ctx: { key: string; correlation: string }) {
    const out = await this.store.bind({
      enrollment: tokenHash(input.enrollment),
      key: ctx.key,
      correlation: ctx.correlation,
      matches: (challenge, stored) => sameDigest(codeDigest(challenge, input.code), stored),
    })
    if (out === 'invalid')
      throw new DomainError(
        'unauthenticated',
        'INVALID_ENROLLMENT',
        'The enrollment or code is invalid or expired',
      )
    if (out === 'replay')
      throw new DomainError(
        'conflict',
        'IDEMPOTENCY_CONFLICT',
        'This request key was already used. Use a new key',
      )
    return { activated: true }
  }
}
