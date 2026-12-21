import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { settlePaymentRefusal } from '../../domain/errors/payments.errors'
import type { Allocate, Verdict } from '../../domain/rules/payment-settle.rules'
import type { PaymentReach } from '../ports/payment-read.port'
import type { PaymentSettlePort, SettlePaymentOutcome } from '../ports/payment-settle.port'

const hash = (parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
/** Finance checks the money and applies it to specific charges. */
export class PaymentSettleService {
  constructor(
    private readonly store: PaymentSettlePort,
    private readonly auth: Authorizer,
  ) {}
  private async staff(actor: Actor, operation: string): Promise<PaymentReach> {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    return r
  }
  private done(out: SettlePaymentOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw settlePaymentRefusal(out.outcome)
  }
  async allocate(
    actor: Actor,
    id: string,
    version: number,
    v: Allocate,
    ctx: { key: string; correlation: string },
  ) {
    const reach = await this.staff(actor, 'post_payments_id_allocate')
    return this.done(
      await this.store.allocate({
        id,
        version,
        allocations: v.allocations,
        principal: actor.principal,
        reach,
        key: ctx.key,
        requestHash: hash([
          'post_payments_id_allocate',
          actor.principal,
          id,
          String(version),
          JSON.stringify(v),
        ]),
        correlation: ctx.correlation,
      }),
    )
  }
  async verify(
    actor: Actor,
    id: string,
    version: number,
    v: Verdict,
    ctx: { key: string; correlation: string },
  ) {
    const reach = await this.staff(actor, 'post_payments_id_verify')
    return this.done(
      await this.store.verify({
        id,
        version,
        verdict: v,
        principal: actor.principal,
        reach,
        key: ctx.key,
        requestHash: hash([
          'post_payments_id_verify',
          actor.principal,
          id,
          String(version),
          JSON.stringify(v),
        ]),
        correlation: ctx.correlation,
      }),
    )
  }
}
