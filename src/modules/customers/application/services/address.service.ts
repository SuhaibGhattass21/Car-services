import { AddressNotFound } from '../../domain/errors/customers.errors'
import { addressRefusal } from '../../domain/errors/customers.errors'
import { createHash } from 'node:crypto'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { addressListing, type AddressFilters, type NewAddress } from '../../domain/rules/address.rules'
import { AddressOutcome, AddressPort } from '../ports/address.port'
/** A customer's saved places. Only the customer who owns them can see or change them. */
export class AddressService {
  constructor(private readonly store: AddressPort) {}
  private customer(actor: Actor) {
    if (actor.kind !== 'customer') throw new RoleDenied()
  }
  private done(out: AddressOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw addressRefusal(out.outcome)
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
    if (!a) throw new AddressNotFound()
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
