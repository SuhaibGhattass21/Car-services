import { DomainError, type ErrorKind } from '../../../../shared/errors'

export const ISSUE_CHALLENGE_REFUSALS: Record<string, [ErrorKind, string, string]> = {
  conflict: ['conflict', 'IDEMPOTENCY_CONFLICT', 'This request key was used for a different request'],
  not_found: ['not_found', 'NOT_FOUND', 'Nothing to confirm was found'],
  stale: ['conflict', 'STALE_REVISION', 'A newer revision exists. Reload it and try again'],
  not_actionable: ['invalid', 'NOT_ACTIONABLE', 'This cannot be confirmed in its current state'],
  phone_mismatch: ['invalid', 'PHONE_MISMATCH', 'The code can only be sent to your verified phone'],
  needs_account: ['forbidden', 'ACCOUNT_REQUIRED', 'Sign in to a registered account to confirm this'],
}
/** Typed refusal for a store outcome. */
export const issueChallengeRefusal = (outcome: string) =>
  new DomainError(...ISSUE_CHALLENGE_REFUSALS[outcome])

export class SessionNotFound extends DomainError {
  constructor() {
    super('not_found', 'NOT_FOUND', 'Session not found')
  }
}
