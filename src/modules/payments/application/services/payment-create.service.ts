import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { createPaymentRefusal } from '../../domain/errors/payments.errors'
import type { NewPayment } from '../../domain/rules/payment-create.rules'
import type { PaymentCreatePort, Payer } from '../ports/payment-create.port'

/** A customer, Finance, a cashier or a collector reports money received for a request. It stays pending until Finance verifies it. */
export class PaymentCreateService {
  constructor(
    private readonly store: PaymentCreatePort,
    private readonly auth: Authorizer,
  ) {}
  async create(actor: Actor, v: NewPayment, ctx: { key: string; correlation: string }) {
    let who: Payer
    if (actor.kind === 'customer') {
      // Customers pay by transfer. Cash is taken by people who are authorized to hold it.
      if (v.method === 'cash') throw createPaymentRefusal('cash_restricted')
      who = { customer: true }
    } else {
      const scopes: Scope[] = await this.auth.scopes(actor.principal, 'post_payments')
      const reach = {
        all: scopes.includes('organization'),
        department: scopes.includes('department'),
        assigned: scopes.includes('own') || scopes.includes('assigned'),
      }
      if (!reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
      who = { customer: false, reach }
    }
    const out = await this.store.create({
      value: v,
      principal: actor.principal,
      who,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_payments', actor.principal, JSON.stringify(v)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw createPaymentRefusal(out.outcome)
  }
}
