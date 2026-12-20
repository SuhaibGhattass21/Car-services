import { createHash } from 'node:crypto'
import { requireScope, type Authorizer, type Scope } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import {
  customerListing,
  type Contact,
  type Customer,
  type CustomerFilters,
  type Deactivation,
  type NewCustomer,
} from '../domain/customer'

/** Which customers a staff member reaches: all, or those on tasks their department or they hold. */
export type CustomerReach = { all: boolean; department: boolean; assigned: boolean }
export type CustomerRefusal =
  'conflict' | 'not_found' | 'stale' | 'proof' | 'inactive' | 'bad_case' | 'open_jobs' | 'open_balance'
export type CustomerOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: CustomerRefusal }
export interface Customers {
  list(
    p: Page & { limit: number },
    f: CustomerFilters,
    self: string,
    r: CustomerReach,
  ): Promise<(Customer & { mark: string })[]>
  find(id: string, self: string, r: CustomerReach): Promise<Customer | null>
  contact(id: string, self: string, r: CustomerReach, correlation: string): Promise<Contact | null>
  link(i: {
    value: NewCustomer
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<CustomerOutcome>
  deactivate(i: {
    id: string
    value: Deactivation
    version: number
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<CustomerOutcome>
}
const REFUSALS: Record<CustomerRefusal, [404 | 409 | 412 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Customer not found'],
  stale: [412, 'STALE_VERSION', 'The customer changed since you read it'],
  proof: [
    422,
    'OTP_NOT_COMPLETED',
    'The customer must finish the phone code themselves, recently, for this number',
  ],
  inactive: [409, 'CUSTOMER_INACTIVE', 'The customer account is already closed'],
  bad_case: [422, 'CASE_NOT_APPROVED', 'An approved deletion review for this customer is required'],
  open_jobs: [422, 'OPEN_WORK', 'The customer still has unfinished requests, jobs or disputes'],
  open_balance: [422, 'OPEN_BALANCE', 'The customer still has unsettled invoices or payments'],
}
const hash = (parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
/** Customer profiles for staff. The phone code is always completed by the customer, never by staff. */
export class CustomerService {
  constructor(
    private readonly store: Customers,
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
    if (!r.all && !r.department && !r.assigned)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    return r
  }
  private done(out: CustomerOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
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
    if (!c) throw new Denied(404, 'NOT_FOUND', 'Customer not found')
    return c
  }
  /** Contact details are read only where the contact grant itself is held, and every read is logged. */
  async contact(actor: Actor, id: string, correlation: string) {
    const r = await this.staff(actor, 'get_customers_id_contact')
    const c = await this.store.contact(id, actor.principal, r, correlation)
    if (!c) throw new Denied(404, 'NOT_FOUND', 'Customer not found')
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
