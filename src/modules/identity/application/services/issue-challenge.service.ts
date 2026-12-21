import { issueChallengeRefusal } from '../../domain/errors/identity.errors'
import { createHash, randomUUID } from 'node:crypto'
import {
  codeDigest,
  newCode,
  PUBLIC_PURPOSES,
  type ChallengeRequest,
} from '../../domain/rules/credentials.rules'
import { deliver, type CodeSender } from '../ports/code-sender.port'
import type { Capabilities } from '../ports/capability.port'
import type { Actor } from '../../../../shared/actor'
import { DomainError } from '../../../../shared/errors'
import { ChallengePort, Bound, BoundChallengePort } from '../ports/issue-challenge.port'
export class IssueChallenge {
  constructor(
    private readonly store: ChallengePort,
    private readonly sender: CodeSender,
    private readonly bound: BoundChallengePort,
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
      throw new DomainError('unavailable', 'THROTTLE_UNAVAILABLE', 'Try again later')
    }
    if (!ok) throw new DomainError('limited', 'TOO_MANY_ATTEMPTS', 'Try again later')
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
      throw new DomainError(
        'conflict',
        'IDEMPOTENCY_CONFLICT',
        'This request key was used for a different request',
      )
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
        throw new DomainError('forbidden', 'ROLE_DENIED', 'This is for customer accounts')
      principal = ctx.actor.principal
    } else if (purpose === 'dispatch' && ctx.capability) {
      guest = (await this.capabilities.resolve(ctx.capability))?.request
    }
    if (!principal && !guest)
      throw new DomainError(
        'unauthenticated',
        'SESSION_REQUIRED',
        'Sign in before requesting this challenge',
      )
    let ok: boolean
    try {
      ok = await this.store.allowed(request.phone)
    } catch {
      throw new DomainError('unavailable', 'THROTTLE_UNAVAILABLE', 'Try again later')
    }
    if (!ok) throw new DomainError('limited', 'TOO_MANY_ATTEMPTS', 'Try again later')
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
    throw issueChallengeRefusal(out.outcome)
  }
}
