import { phoneRefusal } from '../../domain/errors/customers.errors'
import { createHash } from 'node:crypto'
import { codeDigest, sameDigest } from '../../../identity/domain/rules/credentials.rules'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import type { PhoneChange } from '../../domain/rules/phone-change.rules'
import { PhoneChangePort } from '../ports/phone-change.port'
/**
 * Moves a customer to a new phone. Both numbers must prove themselves: the current one with a step-up code
 * and the new one with a registration code. Every session ends, so the customer signs in again.
 */
export class ChangePhone {
  constructor(private readonly store: PhoneChangePort) {}
  async execute(actor: Actor, v: PhoneChange, ctx: { key: string; correlation: string }) {
    if (actor.kind !== 'customer') throw new RoleDenied()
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
    throw phoneRefusal(out.outcome)
  }
}
