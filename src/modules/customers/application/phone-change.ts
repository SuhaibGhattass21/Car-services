import { createHash } from 'node:crypto'
import { codeDigest, sameDigest } from '../../identity/domain/credentials'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import type { PhoneChange } from '../domain/phone-change'

export type PhoneOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | { outcome: 'conflict' | 'invalid' | 'same_phone' | 'taken' | 'no_customer' }
export interface PhoneChanges {
  change(i: {
    principal: string
    newPhone: string
    oldChallenge: string
    newChallenge: string
    matchesOld: (id: string, stored: string) => boolean
    matchesNew: (id: string, stored: string) => boolean
    key: string
    requestHash: string
    correlation: string
  }): Promise<PhoneOutcome>
}
const REFUSALS: Record<
  'conflict' | 'invalid' | 'same_phone' | 'taken' | 'no_customer',
  [401 | 403 | 409 | 422, string, string]
> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  invalid: [401, 'INVALID_CODE', 'A code is invalid or expired'],
  same_phone: [422, 'SAME_PHONE', 'The new phone is the one you already have'],
  taken: [409, 'PHONE_REGISTERED', 'This phone is already registered'],
  no_customer: [403, 'ROLE_DENIED', 'You are not allowed to do this'],
}
/**
 * Moves a customer to a new phone. Both numbers must prove themselves: the current one with a step-up code
 * and the new one with a registration code. Every session ends, so the customer signs in again.
 */
export class ChangePhone {
  constructor(private readonly store: PhoneChanges) {}
  async execute(actor: Actor, v: PhoneChange, ctx: { key: string; correlation: string }) {
    if (actor.kind !== 'customer') throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    const out = await this.store.change({
      principal: actor.principal,
      newPhone: v.new_phone,
      oldChallenge: v.old_challenge,
      newChallenge: v.new_challenge,
      matchesOld: (id, stored) => sameDigest(codeDigest(id, v.old_code), stored),
      matchesNew: (id, stored) => sameDigest(codeDigest(id, v.new_code), stored),
      key: ctx.key,
      // The codes never reach replay history. The key binds to the challenges and the number.
      requestHash: createHash('sha256')
        .update(
          ['post_me_phone', actor.principal, v.new_phone, v.old_challenge, v.new_challenge].join('\n'),
        )
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
