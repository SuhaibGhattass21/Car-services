import { randomUUID } from 'node:crypto'
import { codeDigest, newCode, PUBLIC_PURPOSES, type ChallengeRequest } from '../domain/credentials'
import type { CodeSender } from './activate-staff'
import { Denied } from './staff-login'

export type Issued = { challenge_id: string; expires_at: string }
export interface Challenges {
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
export class IssueChallenge {
  constructor(
    private readonly store: Challenges,
    private readonly sender: CodeSender,
    private readonly ttlMinutes = 5,
    private readonly now: () => number = Date.now,
  ) {}
  async execute(request: ChallengeRequest, ctx: { key: string }) {
    if (!PUBLIC_PURPOSES.includes(request.purpose))
      throw new Denied(401, 'SESSION_REQUIRED', 'Sign in before requesting this challenge')
    let ok: boolean
    try {
      ok = await this.store.allowed(request.phone)
    } catch {
      throw new Denied(503, 'THROTTLE_UNAVAILABLE', 'Try again later')
    }
    if (!ok) throw new Denied(429, 'TOO_MANY_ATTEMPTS', 'Try again later')
    const code = newCode(),
      id = randomUUID()
    const out = await this.store.issue({
      request,
      key: ctx.key,
      id,
      digest: codeDigest(id, code),
      expires: new Date(this.now() + this.ttlMinutes * 60000),
      deliver: (phone) => this.sender.send(phone, code),
    })
    if (out.outcome === 'conflict')
      throw new Denied(409, 'IDEMPOTENCY_CONFLICT', 'This request key was used for a different request')
    return out.result
  }
}
