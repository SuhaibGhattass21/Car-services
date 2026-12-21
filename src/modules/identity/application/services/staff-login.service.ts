import { DomainError } from '../../../../shared/errors'
import { randomUUID } from 'node:crypto'
import type { CodeSender } from '../ports/code-sender.port'
import {
  checkPassword,
  codeDigest,
  matchTotp,
  newCode,
  newToken,
  sameDigest,
  openSecret,
  tokenHash,
  type StaffLogin,
} from '../../domain/rules/credentials.rules'
import { StaffRecord, StaffAuthPort } from '../ports/staff-login.port'
const REJECT = () =>
  new DomainError('unauthenticated', 'INVALID_CREDENTIALS', 'Check your sign-in details')
export class StaffSignIn {
  constructor(
    private readonly auth: StaffAuthPort,
    private readonly ttlMinutes: number,
    private readonly sender: CodeSender,
    private readonly codeMinutes = 5,
    private readonly now: () => number = Date.now,
  ) {}
  async execute(
    input: StaffLogin,
    ctx: { key: string; device: string; correlation: string; withToken: boolean },
  ) {
    if (await this.auth.blocked(input.login))
      throw new DomainError('limited', 'TOO_MANY_ATTEMPTS', 'Try again later')
    const staff = await this.auth.find(input.login)
    const passwordOk = await checkPassword(input.password, staff?.password_hash ?? null)
    if (!staff || !passwordOk || !staff.eligible) {
      await this.auth.failed(input.login)
      throw REJECT()
    }
    const enrolled = staff.mfa_cipher !== null
    if (enrolled) {
      // Authenticator app. Kept for accounts that enrolled one.
      if (!input.second_factor)
        throw new DomainError('unauthenticated', 'SECOND_FACTOR_REQUIRED', 'Enter your second factor')
      let step: number | null = null
      try {
        step = matchTotp(openSecret(staff.mfa_cipher as string), input.second_factor, this.now())
      } catch {
        step = null
      }
      if (step === null || !(await this.auth.firstUse(staff.principal, step))) {
        await this.auth.failed(input.login)
        throw REJECT()
      }
    } else if (!input.second_factor) {
      // Every other staff account signs in with a code sent to its verified phone.
      await this.sendCode(staff, input.login)
      throw new DomainError(
        'unauthenticated',
        'SECOND_FACTOR_REQUIRED',
        'Enter the code sent to your phone',
      )
    } else {
      const code = input.second_factor
      const ok = await this.auth.redeemCode(staff.principal, (id, stored) =>
        sameDigest(codeDigest(id, code), stored),
      )
      if (!ok) {
        await this.auth.failed(input.login)
        throw REJECT()
      }
    }
    const token = newToken()
    const expires = new Date(this.now() + this.ttlMinutes * 60000)
    const outcome = await this.auth.issue({
      principal: staff.principal,
      device: ctx.device,
      key: ctx.key,
      login: input.login,
      hash: tokenHash(token),
      expires,
      mfa: true,
      correlation: ctx.correlation,
    })
    if (outcome !== 'issued')
      throw new DomainError(
        'conflict',
        'IDEMPOTENCY_CONFLICT',
        'This request key was already used. Sign in again with a new key',
      )
    await this.auth.cleared(input.login)
    return { token, expires_at: expires.toISOString(), withToken: ctx.withToken }
  }
  private async sendCode(staff: StaffRecord, login: string) {
    if (!(await this.auth.codeAllowed(login)))
      throw new DomainError('limited', 'TOO_MANY_ATTEMPTS', 'Try again later')
    const id = randomUUID(),
      code = newCode()
    try {
      await this.auth.sendCode({
        principal: staff.principal,
        challenge: {
          id,
          digest: codeDigest(id, code),
          expires: new Date(this.now() + this.codeMinutes * 60000),
        },
        deliver: () => this.sender.send(staff.phone, code),
      })
    } catch (e) {
      if (e instanceof DomainError) throw e
      throw new DomainError('unavailable', 'DELIVERY_UNAVAILABLE', 'Code delivery is not available')
    }
  }
}
