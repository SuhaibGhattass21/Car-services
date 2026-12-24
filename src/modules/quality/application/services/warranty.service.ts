import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  CREATE_WARRANTY_REFUSALS,
  WarrantyNotFound,
  refusalOf,
} from '../../domain/errors/quality.errors'
import {
  warrantyListing,
  type NewWarranty,
  type WarrantyFilters,
} from '../../domain/rules/warranty.rules'
import type { Reach } from '../ports/qc.port'
import type { WarrantyPort } from '../ports/warranty.port'

/** Technical staff and Customer Service record the coverage a provider actually documents. */
export class WarrantyService {
  constructor(
    private readonly store: WarrantyPort,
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
  async list(actor: Actor, page: Page, filters: WarrantyFilters) {
    const r = await this.reach(actor, 'get_warranties')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...x }) => x),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(warrantyListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_warranties_id')
    const x = await this.store.find(id, actor.principal, r)
    if (!x) throw new WarrantyNotFound()
    return x
  }
  async create(actor: Actor, id: string, v: NewWarranty, ctx: { key: string; correlation: string }) {
    const reach = await this.reach(actor, 'post_warranties')
    const out = await this.store.create({
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_warranties', actor.principal, JSON.stringify(v)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
      id,
      value: v,
    })
    if (out.outcome === 'done' || out.outcome === 'replay')
      return (out as unknown as { receipt: { version: number } }).receipt
    throw refusalOf(CREATE_WARRANTY_REFUSALS, out.outcome)
  }
}
