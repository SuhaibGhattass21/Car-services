import { hashPassword, newToken, tokenHash } from '../domain/credentials'
import { Denied } from './staff-login'

export type Activated = 'activated' | 'invalid' | 'replay'
export interface Activations {
  activate(i: {
    invitation: string
    passwordHash: string
    enrollment: string
    enrollmentExpires: Date
    key: string
    correlation: string
  }): Promise<Activated>
}
/** Consumes one activation invitation, sets the first password and returns an enrollment-only credential. No session is issued. */
export class ActivateStaff {
  constructor(
    private readonly store: Activations,
    private readonly enrollmentMinutes = 15,
    private readonly now: () => number = Date.now,
  ) {}
  async execute(
    input: { invitation: string; password: string },
    ctx: { key: string; correlation: string },
  ) {
    const enrollment = newToken()
    const out = await this.store.activate({
      invitation: tokenHash(input.invitation),
      passwordHash: await hashPassword(input.password),
      enrollment: tokenHash(enrollment),
      enrollmentExpires: new Date(this.now() + this.enrollmentMinutes * 60000),
      key: ctx.key,
      correlation: ctx.correlation,
    })
    if (out === 'invalid')
      throw new Denied(401, 'INVALID_INVITATION', 'The invitation is invalid or expired')
    if (out === 'replay')
      throw new Denied(409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used. Use a new key')
    return { enrollment }
  }
}
