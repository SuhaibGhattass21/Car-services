export type Enrolled =
  | { status: 'enrolled'; version: number }
  | { status: 'already' }
  | { status: 'replay' }
  | { status: 'gone' }
export interface MfaEnrollmentPort {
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
