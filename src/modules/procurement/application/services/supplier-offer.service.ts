import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  SupplierOfferNotFound,
  CREATE_OFFER_REFUSALS,
  refusalOf,
} from '../../domain/errors/procurement.errors'
import { offerListing, type OfferFilters, type NewOffer } from '../../domain/rules/supplier-offer.rules'
import type { SupplierOfferPort } from '../ports/supplier-offer.port'
import type { Reach } from '../ports/purchase.port'

/** Procurement records what suppliers offer for a part request. Offers are nonbinding. */
export class SupplierOfferService {
  constructor(
    private readonly store: SupplierOfferPort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<Reach> {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    return r
  }
  async list(actor: Actor, page: Page, filters: OfferFilters) {
    const r = await this.reach(actor, 'get_supplier_offers')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...o }) => o),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(offerListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_supplier_offers_id')
    const o = await this.store.find(id, actor.principal, r)
    if (!o) throw new SupplierOfferNotFound()
    return o
  }
  async create(actor: Actor, v: NewOffer, ctx: { key: string; correlation: string }) {
    const reach = await this.reach(actor, 'post_supplier_offers')
    const out = await this.store.create({
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(
          [
            'post_supplier_offers',
            actor.principal,
            JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x)),
          ].join('\n'),
        )
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay')
      return (out as unknown as { receipt: { version: number } }).receipt
    throw refusalOf(CREATE_OFFER_REFUSALS, out.outcome)
  }
}
