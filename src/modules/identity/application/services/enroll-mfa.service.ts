import { createHash } from 'node:crypto'
import { matchTotp, sealSecret } from '../../domain/rules/credentials.rules'
import type { Actor } from '../../../../shared/actor'
import { DomainError } from '../../../../shared/errors'
import { MfaEnrollmentPort } from '../ports/enroll-mfa.port'
export class EnrollMfa {
  constructor(
    private readonly store: MfaEnrollmentPort,
    private readonly now: () => number = Date.now,
  ) {}
  async execute(
    actor: Actor,
    input: { secret: string; code: string },
    ctx: { key: string; correlation: string },
  ) {
    if (actor.kind === 'customer')
      throw new DomainError('forbidden', 'ROLE_DENIED', 'Authenticator enrollment is for staff accounts')
    const step = matchTotp(input.secret, input.code, this.now())
    if (step === null || !(await this.store.firstUse(actor.principal, step)))
      throw new DomainError('invalid', 'INVALID_CODE', 'The code does not match the secret')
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
      throw new DomainError(
        'conflict',
        'MFA_ALREADY_ENROLLED',
        'An authenticator app is already enrolled',
      )
    if (out.status === 'replay')
      throw new DomainError(
        'conflict',
        'IDEMPOTENCY_CONFLICT',
        'This request key was already used. Use a new key',
      )
    if (out.status === 'gone')
      throw new DomainError('unauthenticated', 'SESSION_REQUIRED', 'Sign in again')
    return { id: actor.principal, version: out.version, state: 'enrolled', correlation: ctx.correlation }
  }
}
