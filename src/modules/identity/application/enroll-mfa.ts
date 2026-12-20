import { createHash } from 'node:crypto'
import { matchTotp, sealSecret } from '../domain/credentials'
import type { Actor } from '../../../shared/actor'
import { Denied } from '../../../shared/errors'

export type Enrolled =
  | { status: 'enrolled'; version: number }
  | { status: 'already' }
  | { status: 'replay' }
  | { status: 'gone' }
export interface MfaEnrollments {
  /** True the first time a TOTP step is used for this account. */
  firstUse(principal: string, step: number): Promise<boolean>
  enroll(i: {
    principal: string
    session: string
    cipher: string
    key: string
    requestHash: string
    correlation: string
  }): Promise<Enrolled>
}
/**
 * Binds an authenticator app to the signed-in staff account. The caller supplies the secret and proves they hold it
 * with a current code. An account that already has one cannot replace it here.
 */
export class EnrollMfa {
  constructor(
    private readonly store: MfaEnrollments,
    private readonly now: () => number = Date.now,
  ) {}
  async execute(
    actor: Actor,
    input: { secret: string; code: string },
    ctx: { key: string; correlation: string },
  ) {
    if (actor.kind === 'customer')
      throw new Denied(403, 'ROLE_DENIED', 'Authenticator enrollment is for staff accounts')
    const step = matchTotp(input.secret, input.code, this.now())
    if (step === null || !(await this.store.firstUse(actor.principal, step)))
      throw new Denied(422, 'INVALID_CODE', 'The code does not match the secret')
    const out = await this.store.enroll({
      principal: actor.principal,
      session: actor.session,
      cipher: sealSecret(input.secret),
      key: ctx.key,
      // Keyed on the account only. The secret never reaches replay history.
      requestHash: createHash('sha256')
        .update('post_auth_mfa_enroll\n' + actor.principal)
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.status === 'already')
      throw new Denied(409, 'MFA_ALREADY_ENROLLED', 'An authenticator app is already enrolled')
    if (out.status === 'replay')
      throw new Denied(409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used. Use a new key')
    if (out.status === 'gone') throw new Denied(401, 'SESSION_REQUIRED', 'Sign in again')
    return { id: actor.principal, version: out.version, state: 'enrolled', correlation: ctx.correlation }
  }
}
