import { codeDigest, sameDigest, tokenHash } from '../domain/credentials'
import { Denied } from '../../../shared/errors'

export type FactorResult = 'activated' | 'invalid' | 'replay'
export interface Factors {
  bind(i: {
    enrollment: string
    key: string
    correlation: string
    matches: (challenge: string, stored: string) => boolean
  }): Promise<FactorResult>
}
/** Consumes the enrollment credential and its phone code, then activates the staff identity. */
export class ActivateFactor {
  constructor(private readonly store: Factors) {}
  async execute(input: { enrollment: string; code: string }, ctx: { key: string; correlation: string }) {
    const out = await this.store.bind({
      enrollment: tokenHash(input.enrollment),
      key: ctx.key,
      correlation: ctx.correlation,
      matches: (challenge, stored) => sameDigest(codeDigest(challenge, input.code), stored),
    })
    if (out === 'invalid')
      throw new Denied(401, 'INVALID_ENROLLMENT', 'The enrollment or code is invalid or expired')
    if (out === 'replay')
      throw new Denied(409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used. Use a new key')
    return { activated: true }
  }
}
