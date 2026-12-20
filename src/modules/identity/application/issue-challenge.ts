import { createHash, randomUUID } from 'node:crypto'
import { codeDigest, newCode, PUBLIC_PURPOSES, type ChallengeRequest } from '../domain/credentials'
import { deliver, type CodeSender } from './activate-staff'
import type { Capabilities } from './capabilities'
import type { Actor } from '../../../shared/actor'
import { Denied } from '../../../shared/errors'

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
/** Challenges tied to an authenticated caller and, for dispatch and quote, to one target revision. */
export interface BoundChallenges {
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
const BOUND_REFUSALS: Record<string, [Denied['status'], string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was used for a different request'],
  not_found: [404, 'NOT_FOUND', 'Nothing to confirm was found'],
  stale: [409, 'STALE_REVISION', 'A newer revision exists. Reload it and try again'],
  not_actionable: [422, 'NOT_ACTIONABLE', 'This cannot be confirmed in its current state'],
  phone_mismatch: [422, 'PHONE_MISMATCH', 'The code can only be sent to your verified phone'],
  needs_account: [403, 'ACCOUNT_REQUIRED', 'Sign in to a registered account to confirm this'],
}
export class IssueChallenge {
  constructor(
    private readonly store: Challenges,
    private readonly sender: CodeSender,
    private readonly bound: BoundChallenges,
    private readonly capabilities: Capabilities,
    private readonly ttlMinutes = 5,
    private readonly now: () => number = Date.now,
  ) {}
  async execute(
    request: ChallengeRequest,
    ctx: { key: string; actor?: Actor; capability?: string; correlation?: string },
  ) {
    if (!PUBLIC_PURPOSES.includes(request.purpose)) return this.executeBound(request, ctx)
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
      deliver: (phone) => deliver(() => this.sender.send(phone, code)),
    })
    if (out.outcome === 'conflict')
      throw new Denied(409, 'IDEMPOTENCY_CONFLICT', 'This request key was used for a different request')
    return out.result
  }
  private async executeBound(
    request: ChallengeRequest,
    ctx: { key: string; actor?: Actor; capability?: string; correlation?: string },
  ) {
    const purpose = request.purpose as Bound['purpose']
    let principal: string | undefined, guest: string | undefined
    if (ctx.actor) {
      // Customers only. Staff accounts have no customer privileges here.
      if (ctx.actor.kind !== 'customer')
        throw new Denied(403, 'ROLE_DENIED', 'This is for customer accounts')
      principal = ctx.actor.principal
    } else if (purpose === 'dispatch' && ctx.capability) {
      guest = (await this.capabilities.resolve(ctx.capability))?.request
    }
    if (!principal && !guest)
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
    const out = await this.bound.issue({
      binding: {
        purpose,
        phone: request.phone,
        target: request.target,
        revision: request.revision,
        principal,
        request: guest,
      },
      key: ctx.key,
      // Bound to the caller too, so a key cannot be replayed to read another caller's challenge.
      requestHash: createHash('sha256')
        .update(
          [
            'post_auth_challenges',
            purpose,
            request.phone,
            request.target ?? '',
            request.revision ?? '',
            principal ? 'p:' + principal : 'r:' + guest,
          ].join('\n'),
        )
        .digest('hex'),
      id,
      digest: codeDigest(id, code),
      expires: new Date(this.now() + this.ttlMinutes * 60000),
      deliver: (phone) => deliver(() => this.sender.send(phone, code)),
      correlation: ctx.correlation ?? randomUUID(),
    })
    if (out.outcome === 'issued' || out.outcome === 'replay') return out.result
    const [status, errorCode, message] = BOUND_REFUSALS[out.outcome]
    throw new Denied(status, errorCode, message)
  }
}
