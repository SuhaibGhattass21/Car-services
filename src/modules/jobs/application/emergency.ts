import { createHash, randomUUID } from 'node:crypto'
import type { CapabilityIssuer, Capabilities } from '../../identity/application/capabilities'
import { deliver, type CodeSender } from '../../identity/application/activate-staff'
import type { Receipt } from '../../identity/application/roles'
import { Denied } from '../../identity/application/staff-login'
import { codeDigest, newCode, sameDigest } from '../../identity/domain/credentials'
import { CONTACT_CODE_MINUTES, type NewEmergency } from '../domain/emergency'

export type EmergencyRefusal =
  'conflict' | 'busy' | 'invalid_service' | 'invalid_reference' | 'not_found' | 'stale' | 'invalid_asset'
export type Created = { id: string; version: number; challenge_id: string; ref: string }
export type Resent = { challenge_id: string; expires_at: string }
export type EmergencyOutcome<T> =
  { outcome: 'done'; result: T } | { outcome: 'replay'; receipt: T } | { outcome: EmergencyRefusal }
export type ContactOutcome = { status: 'verified'; request: string } | { status: 'invalid' | 'replay' }
export interface Emergencies {
  allowed(phone: string): Promise<boolean>
  create(i: {
    value: NewEmergency
    id: string
    challenge: string
    digest: string
    expires: Date
    deliver: (phone: string) => Promise<void>
    key: string
    requestHash: string
    correlation: string
  }): Promise<EmergencyOutcome<Created>>
  contact(i: {
    request: string
    challenge: string
    matches: (id: string, stored: string) => boolean
    key: string
    requestHash: string
    correlation: string
  }): Promise<ContactOutcome>
  resend(i: {
    request: string
    phone: string
    challenge: string
    digest: string
    expires: Date
    deliver: (phone: string) => Promise<void>
    key: string
    requestHash: string
    correlation: string
  }): Promise<EmergencyOutcome<Resent>>
  evidence(i: {
    request: string
    assets: string[]
    version: number
    key: string
    requestHash: string
    correlation: string
  }): Promise<EmergencyOutcome<Receipt>>
}
const REFUSALS: Record<EmergencyRefusal, [404 | 409 | 412 | 422 | 429, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  busy: [
    429,
    'TOO_MANY_OPEN_REQUESTS',
    'This number already has open emergency requests. Try again later',
  ],
  invalid_service: [422, 'INVALID_SERVICES', 'Choose emergency services that are offered'],
  invalid_reference: [422, 'INVALID_REFERENCE', 'Check the make, model and plate'],
  not_found: [404, 'NOT_FOUND', 'Request not found'],
  stale: [412, 'STALE_VERSION', 'The request changed since you read it'],
  invalid_asset: [422, 'INVALID_ASSET', 'Only clean files uploaded for this request can be attached'],
}
const hash = (parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
/** Guest emergency intake: a phone-verified, request-only path with no account. */
export class EmergencyService {
  constructor(
    private readonly store: Emergencies,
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
      throw new Denied(503, 'THROTTLE_UNAVAILABLE', 'Try again later')
    }
    if (!ok) throw new Denied(429, 'TOO_MANY_ATTEMPTS', 'Try again later')
  }
  private done<T>(out: EmergencyOutcome<T>): T {
    if (out.outcome === 'done') return out.result
    if (out.outcome === 'replay') return out.receipt
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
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
      throw new Denied(409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used. Use a new key')
    throw new Denied(401, 'INVALID_CODE', 'The code is invalid or expired')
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
      throw new Denied(401, 'CAPABILITY_REQUIRED', 'A valid request capability is required')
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
