import { emergencyRefusal } from '../../domain/errors/jobs.errors'
import { createHash, randomUUID } from 'node:crypto'
import type { CapabilityIssuer, Capabilities } from '../../../identity/application/ports/capability.port'
import { deliver, type CodeSender } from '../../../identity/application/ports/code-sender.port'
import { DomainError } from '../../../../shared/errors'
import { codeDigest, newCode, sameDigest } from '../../../identity/domain/rules/credentials.rules'
import { CONTACT_CODE_MINUTES, type NewEmergency } from '../../domain/rules/emergency.rules'
import { EmergencyOutcome, EmergencyPort } from '../ports/emergency.port'
const hash = (parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
/** Guest emergency intake: a phone-verified, request-only path with no account. */
export class EmergencyService {
  constructor(
    private readonly store: EmergencyPort,
    private readonly sender: CodeSender,
    private readonly capabilities: Capabilities,
    private readonly issuer: CapabilityIssuer,
    private readonly now: () => number = Date.now,
  ) {}
  private async throttle(phone: string) {
    let ok: boolean
    try {
      ok = await this.store.allowed(phone)
    } catch {
      throw new DomainError('unavailable', 'THROTTLE_UNAVAILABLE', 'Try again later')
    }
    if (!ok) throw new DomainError('limited', 'TOO_MANY_ATTEMPTS', 'Try again later')
  }
  private done<T>(out: EmergencyOutcome<T>): T {
    if (out.outcome === 'done') return out.result
    if (out.outcome === 'replay') return out.receipt
    throw emergencyRefusal(out.outcome)
  }
  async create(v: NewEmergency, ctx: { key: string; correlation: string }) {
    await this.throttle(v.phone)
    const challenge = randomUUID(),
      code = newCode()
    return this.done(
      await this.store.create({
        value: v,
        id: randomUUID(),
        challenge,
        digest: codeDigest(challenge, code),
        expires: new Date(this.now() + CONTACT_CODE_MINUTES * 60_000),
        deliver: (phone) => deliver(() => this.sender.send(phone, code)),
        key: ctx.key,
        requestHash: hash(['post_emergency', JSON.stringify(v)]),
        correlation: ctx.correlation,
      }),
    )
  }
  async contact(
    request: string,
    v: { challenge: string; code: string },
    ctx: { key: string; correlation: string },
  ) {
    const out = await this.store.contact({
      request,
      challenge: v.challenge,
      matches: (id, stored) => sameDigest(codeDigest(id, v.code), stored),
      key: ctx.key,
      // The code never reaches replay history. The key binds to the request and challenge only.
      requestHash: hash(['post_emergency_id_contact', request, v.challenge]),
      correlation: ctx.correlation,
    })
    if (out.status === 'verified') return this.issuer.issue(out.request)
    if (out.status === 'replay')
      throw new DomainError(
        'conflict',
        'IDEMPOTENCY_CONFLICT',
        'This request key was already used. Use a new key',
      )
    throw new DomainError('unauthenticated', 'INVALID_CODE', 'The code is invalid or expired')
  }
  async resend(request: string, v: { phone: string }, ctx: { key: string; correlation: string }) {
    await this.throttle(v.phone)
    const challenge = randomUUID(),
      code = newCode()
    return this.done(
      await this.store.resend({
        request,
        phone: v.phone,
        challenge,
        digest: codeDigest(challenge, code),
        expires: new Date(this.now() + CONTACT_CODE_MINUTES * 60_000),
        deliver: (phone) => deliver(() => this.sender.send(phone, code)),
        key: ctx.key,
        requestHash: hash(['post_emergency_id_resend', request, v.phone]),
        correlation: ctx.correlation,
      }),
    )
  }
  async evidence(
    request: string,
    capability: string | undefined,
    assets: string[],
    version: number,
    ctx: { key: string; correlation: string },
  ) {
    const held = capability ? await this.capabilities.resolve(capability.slice(0, 500)) : null
    // A capability for another request is no capability for this one.
    if (!held || held.request !== request)
      throw new DomainError(
        'unauthenticated',
        'CAPABILITY_REQUIRED',
        'A valid request capability is required',
      )
    return this.done(
      await this.store.evidence({
        request,
        assets,
        version,
        key: ctx.key,
        requestHash: hash([
          'post_emergency_id_evidence',
          request,
          String(version),
          [...assets].sort().join(','),
        ]),
        correlation: ctx.correlation,
      }),
    )
  }
}
