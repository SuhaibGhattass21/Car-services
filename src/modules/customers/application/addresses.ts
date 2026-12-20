import { createHash } from 'node:crypto'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import { addressListing, type Address, type AddressFilters, type NewAddress } from '../domain/address'

export type AddressOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | { outcome: 'conflict' | 'not_found' | 'stale' | 'limit' }
export interface Addresses {
  list(
    p: Page & { limit: number },
    f: AddressFilters,
    self: string,
  ): Promise<(Address & { mark: string })[]>
  find(id: string, self: string): Promise<Address | null>
  create(i: {
    value: NewAddress
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<AddressOutcome>
  archive(i: {
    id: string
    version: number
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<AddressOutcome>
}
const REFUSALS: Record<string, [404 | 409 | 412 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Address not found'],
  stale: [412, 'STALE_VERSION', 'The address changed since you read it'],
  limit: [422, 'ADDRESS_LIMIT', 'Remove a saved address before adding another'],
}
/** A customer's saved places. Only the customer who owns them can see or change them. */
export class AddressService {
  constructor(private readonly store: Addresses) {}
  private customer(actor: Actor) {
    if (actor.kind !== 'customer') throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
  }
  private done(out: AddressOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
  async list(actor: Actor, page: Page, filters: AddressFilters) {
    this.customer(actor)
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...a }) => a),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(addressListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    this.customer(actor)
    const a = await this.store.find(id, actor.principal)
    if (!a) throw new Denied(404, 'NOT_FOUND', 'Address not found')
    return a
  }
  async create(actor: Actor, v: NewAddress, ctx: { key: string; id: string; correlation: string }) {
    this.customer(actor)
    return this.done(
      await this.store.create({
        value: v,
        id: ctx.id,
        key: ctx.key,
        requestHash: createHash('sha256')
          .update(['post_addresses', actor.principal, JSON.stringify(v)].join('\n'))
          .digest('hex'),
        receipt: { id: ctx.id, version: 1, state: 'created', correlation: ctx.correlation },
        actor: actor.principal,
        correlation: ctx.correlation,
      }),
    )
  }
  async archive(actor: Actor, id: string, version: number, ctx: { key: string; correlation: string }) {
    this.customer(actor)
    return this.done(
      await this.store.archive({
        id,
        version,
        key: ctx.key,
        requestHash: createHash('sha256')
          .update(['post_addresses_id_archive', actor.principal, id, String(version)].join('\n'))
          .digest('hex'),
        actor: actor.principal,
        correlation: ctx.correlation,
      }),
    )
  }
}
