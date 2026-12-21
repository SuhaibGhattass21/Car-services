export type RecoveryReceipt = { id: string; version: number; state: string; correlation: string }
export interface RecoveryPort {
  /** Counts recovery requests per login, known or not. False once the window limit is reached. */
  allowed(login: string): Promise<boolean>
  request(i: {
    login: string
    key: string
    requestHash: string
    /** Saved as the outcome of this key, so it is built before the account is looked up. */
    receipt: RecoveryReceipt
    recovery: { digest: string; expires: Date }
    deliver: (phone: string) => Promise<void>
    correlation: string
  }): Promise<{ outcome: 'issued' | 'replay' | 'conflict'; receipt: RecoveryReceipt }>
}
/**
 * Starts password recovery for a staff account. A one-time recovery secret goes to the verified phone on file.
 * The reply is identical whether or not the login exists, so it cannot be used to find accounts.
 */
