import { type ChallengeRequest } from '../../domain/rules/credentials.rules'

export type Issued = { challenge_id: string; expires_at: string }
export interface ChallengePort {
  /** True when this phone may start another challenge in the current window. */
  allowed(phone: string): Promise<boolean>
  issue(i: {
    request: ChallengeRequest
    key: string
    id: string
    digest: string
    expires: Date
    deliver: (phone: string) => Promise<void>
  }): Promise<{ outcome: 'issued' | 'replay' | 'conflict'; result: Issued }>
}
/**
 * Public phone challenges for login and registration. The reply is identical whether or not the phone is known, so it
 * cannot be used to find accounts. Other purposes need a customer session or scoped guest, which do not exist yet.
 */
export type Bound = {
  purpose: 'dispatch' | 'quote' | 'step_up'
  phone: string
  target?: string
  revision?: number
  /** Customer account making the call, if any. */
  principal?: string
  /** Request a guest capability is confined to, if the caller is a guest. */
  request?: string
}
export type BoundOutcome =
  | { outcome: 'issued' | 'replay'; result: Issued }
  | {
      outcome: 'conflict' | 'not_found' | 'stale' | 'not_actionable' | 'phone_mismatch' | 'needs_account'
    }
/** ChallengePort tied to an authenticated caller and, for dispatch and quote, to one target revision. */
export interface BoundChallengePort {
  issue(i: {
    binding: Bound
    key: string
    requestHash: string
    id: string
    digest: string
    expires: Date
    deliver: (phone: string) => Promise<void>
    correlation: string
  }): Promise<BoundOutcome>
}
