import { CustomerNotFound } from '../../domain/errors/customers.errors'
import { customerRefusal } from '../../domain/errors/customers.errors'
import { createHash } from 'node:crypto'
import { requireScope, type Authorizer, type Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  customerListing,
  type CustomerFilters,
  type Deactivation,
  type NewCustomer,
} from '../../domain/rules/customer.rules'
import { CustomerReach, CustomerOutcome, CustomerPort } from '../ports/customer.port'
const hash = (parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
/** Customer profiles for staff. The phone code is always completed by the customer, never by staff. */
export class CustomerService {
  constructor(
    private readonly store: CustomerPort,
    private readonly auth: Authorizer,
  ) {}
  private async staff(actor: Actor, operation: string): Promise<CustomerReach> {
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
  private done(out: CustomerOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw customerRefusal(out.outcome)
  }
  async list(actor: Actor, page: Page, filters: CustomerFilters) {
    const r = await this.staff(actor, 'get_customers')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...c }) => c),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(customerListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.staff(actor, 'get_customers_id')
    const c = await this.store.find(id, actor.principal, r)
    if (!c) throw new CustomerNotFound()
    return c
  }
  /** Contact details are read only where the contact grant itself is held, and every read is logged. */
  async contact(actor: Actor, id: string, correlation: string) {
    const r = await this.staff(actor, 'get_customers_id_contact')
    const c = await this.store.contact(id, actor.principal, r, correlation)
    if (!c) throw new CustomerNotFound()
    return c
  }
  async link(actor: Actor, v: NewCustomer, ctx: { key: string; correlation: string }) {
    await this.staff(actor, 'post_customers')
    return this.done(
      await this.store.link({
        value: v,
        key: ctx.key,
        requestHash: hash(['post_customers', actor.principal, JSON.stringify(v)]),
        actor: actor.principal,
        correlation: ctx.correlation,
      }),
    )
  }
  async deactivate(
    actor: Actor,
    id: string,
    v: Deactivation,
    version: number,
    ctx: { key: string; correlation: string },
  ) {
    await requireScope(this.auth, actor, 'post_customers_id_deactivate', 'organization')
    return this.done(
      await this.store.deactivate({
        id,
        value: v,
        version,
        key: ctx.key,
        requestHash: hash([
          'post_customers_id_deactivate',
          actor.principal,
          id,
          String(version),
          JSON.stringify(v),
        ]),
        actor: actor.principal,
        correlation: ctx.correlation,
      }),
    )
  }
}
