import { createHash } from 'node:crypto'
import { hashPassword, tokenHash } from '../domain/credentials'
import { Denied } from '../../../shared/errors'

export type Reset =
  { status: 'reset'; principal: string; version: number } | { status: 'invalid' } | { status: 'replay' }
export interface Resets {
  reset(i: {
    recovery: string
    passwordHash: string
    key: string
    requestHash: string
    correlation: string
  }): Promise<Reset>
}
/** Consumes a recovery secret once, sets the new password and ends every session of the account. MFA enrollment is untouched. */
export class ResetPassword {
  constructor(private readonly store: Resets) {}
  async execute(
    input: { recovery: string; password: string },
    ctx: { key: string; correlation: string },
  ) {
    const recovery = tokenHash(input.recovery)
    const out = await this.store.reset({
      recovery,
      passwordHash: await hashPassword(input.password),
      key: ctx.key,
      // Keyed on the recovery digest only. The password never reaches replay history.
      requestHash: createHash('sha256')
        .update('post_auth_reset\n' + recovery)
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.status === 'invalid')
      throw new Denied(401, 'INVALID_RECOVERY', 'The recovery link is invalid or expired')
    if (out.status === 'replay')
      throw new Denied(409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used. Use a new key')
    return { id: out.principal, version: out.version, state: 'active', correlation: ctx.correlation }
  }
}
