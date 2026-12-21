export type StaffRecord = {
  principal: string
  password_hash: string | null
  mfa_cipher: string | null
  phone: string
  eligible: boolean
  roles: string[]
}
export type Issued = 'issued' | 'replay' | 'conflict'
export interface StaffAuthPort {
  find(login: string): Promise<StaffRecord | null>
  blocked(login: string): Promise<boolean>
  failed(login: string): Promise<void>
  cleared(login: string): Promise<void>
  /** Counts phone-code sends for a login. False once the window limit is reached. */
  codeAllowed(login: string): Promise<boolean>
  /** Replaces any open sign-in code, stores the new one and delivers it before commit. */
  sendCode(i: {
    principal: string
    challenge: { id: string; digest: string; expires: Date }
    deliver: () => Promise<void>
  }): Promise<void>
  /** Checks the open sign-in code once. A wrong code burns an attempt, a right one is consumed. */
  redeemCode(
    principal: string,
    matches: (challenge: string, stored: string) => boolean,
  ): Promise<boolean>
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
