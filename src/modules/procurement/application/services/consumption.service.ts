import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  ConsumptionNotFound,
  CREATE_CONSUMPTION_REFUSALS,
  refusalOf,
} from '../../domain/errors/procurement.errors'
import {
  consumptionListing,
  type ConsumptionFilters,
  type NewConsumption,
} from '../../domain/rules/consumption.rules'
import type { ConsumptionPort } from '../ports/consumption.port'
import type { Reach } from '../ports/purchase.port'

/** Workshop and technical staff record what they actually used on a work order. */
export class ConsumptionService {
  constructor(
    private readonly store: ConsumptionPort,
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
  async list(actor: Actor, page: Page, filters: ConsumptionFilters) {
    const r = await this.reach(actor, 'get_consumptions')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...c }) => c),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(consumptionListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_consumptions_id')
    const c = await this.store.find(id, actor.principal, r)
    if (!c) throw new ConsumptionNotFound()
    return c
  }
  async create(actor: Actor, v: NewConsumption, ctx: { key: string; correlation: string }) {
    const reach = await this.reach(actor, 'post_consumptions')
    const out = await this.store.create({
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(
          [
            'post_consumptions',
            actor.principal,
            JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x)),
          ].join('\n'),
        )
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw refusalOf(CREATE_CONSUMPTION_REFUSALS, out.outcome)
  }
}
