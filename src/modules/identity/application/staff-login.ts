import {
  checkPassword,
  matchTotp,
  MFA_ROLES,
  newToken,
  openSecret,
  tokenHash,
  type StaffLogin,
} from '../domain/credentials'

export type StaffRecord = {
  principal: string
  password_hash: string | null
  mfa_cipher: string | null
  eligible: boolean
  roles: string[]
}
export type Issued = 'issued' | 'replay' | 'conflict'
export interface StaffAuth {
  find(login: string): Promise<StaffRecord | null>
  blocked(login: string): Promise<boolean>
  failed(login: string): Promise<void>
  cleared(login: string): Promise<void>
  firstUse(principal: string, step: number): Promise<boolean>
  issue(i: {
    principal: string
    device: string
    key: string
    login: string
    hash: string
    expires: Date
    mfa: boolean
    correlation: string
  }): Promise<Issued>
}
export class Denied extends Error {
  constructor(
    readonly status: 401 | 403 | 409 | 429 | 503,
    readonly code: string,
    readonly message: string,
  ) {
    super(message)
  }
}
const REJECT = () => new Denied(401, 'INVALID_CREDENTIALS', 'Check your sign-in details')

export class StaffSignIn {
  constructor(
    private readonly auth: StaffAuth,
    private readonly ttlMinutes: number,
    private readonly now: () => number = Date.now,
  ) {}
  async execute(
    input: StaffLogin,
    ctx: { key: string; device: string; correlation: string; withToken: boolean },
  ) {
    if (await this.auth.blocked(input.login))
      throw new Denied(429, 'TOO_MANY_ATTEMPTS', 'Try again later')
    const staff = await this.auth.find(input.login)
    const passwordOk = await checkPassword(input.password, staff?.password_hash ?? null)
    if (!staff || !passwordOk || !staff.eligible) {
      await this.auth.failed(input.login)
      throw REJECT()
    }
    const privileged = staff.roles.some((r) => MFA_ROLES.includes(r))
    const enrolled = staff.mfa_cipher !== null
    if (privileged && !enrolled)
      throw new Denied(403, 'MFA_ENROLLMENT_REQUIRED', 'Second factor enrollment is required')
    if (enrolled) {
      if (!input.second_factor)
        throw new Denied(401, 'SECOND_FACTOR_REQUIRED', 'Enter your second factor')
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
      mfa: enrolled,
      correlation: ctx.correlation,
    })
    if (outcome !== 'issued')
      throw new Denied(
        409,
        'IDEMPOTENCY_CONFLICT',
        'This request key was already used. Sign in again with a new key',
      )
    await this.auth.cleared(input.login)
    return { token, expires_at: expires.toISOString(), withToken: ctx.withToken }
  }
}
