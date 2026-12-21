import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { PaymentNotFound } from '../../domain/errors/payments.errors'
import { paymentListing, type PaymentFilters } from '../../domain/rules/payment.rules'
import type { PaymentReach, PaymentReadPort } from '../ports/payment-read.port'

/** Finance reads payments it reaches. A customer reads the outcome of their own. */
export class PaymentReadService {
  constructor(
    private readonly store: PaymentReadPort,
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
  async list(actor: Actor, page: Page, filters: PaymentFilters) {
    const r = await this.staff(actor, 'get_payments')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...p }) => p),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(paymentListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.staff(actor, 'get_payments_id')
    const p = await this.store.find(id, actor.principal, r)
    if (!p) throw new PaymentNotFound()
    return p
  }
  async status(actor: Actor, id: string) {
    if (actor.kind !== 'customer') throw new RoleDenied()
    const s = await this.store.status(id, actor.principal)
    if (!s) throw new PaymentNotFound()
    return s
  }
}
