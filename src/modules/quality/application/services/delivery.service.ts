import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  CREATE_DELIVERY_REFUSALS,
  DeliveryNotFound,
  OUTCOME_DELIVERY_REFUSALS,
  refusalOf,
} from '../../domain/errors/quality.errors'
import {
  deliveryListing,
  type DeliveryFilters,
  type DeliveryOutcome,
  type NewDelivery,
} from '../../domain/rules/delivery.rules'
import type { DeliveryDone, DeliveryPort } from '../ports/delivery.port'
import type { Reach } from '../ports/qc.port'

const sha = (...parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
type Ctx = { key: string; correlation: string }

/** Customer Service and Operations plan the hand-back of a vehicle and record how it went. */
export class DeliveryService {
  constructor(
    private readonly store: DeliveryPort,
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
  async list(actor: Actor, page: Page, filters: DeliveryFilters) {
    const r = await this.reach(actor, 'get_deliveries')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...d }) => d),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(deliveryListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_deliveries_id')
    const d = await this.store.find(id, actor.principal, r)
    if (!d) throw new DeliveryNotFound()
    return d
  }
  private done(out: DeliveryDone, table: Parameters<typeof refusalOf>[0]) {
    if (out.outcome === 'done' || out.outcome === 'replay')
      return (out as unknown as { receipt: { version: number } }).receipt
    throw refusalOf(table, out.outcome)
  }
  async create(actor: Actor, v: NewDelivery, ctx: Ctx) {
    const reach = await this.reach(actor, 'post_deliveries')
    return this.done(
      await this.store.create({
        value: v,
        principal: actor.principal,
        reach,
        key: ctx.key,
        requestHash: sha('post_deliveries', actor.principal, JSON.stringify(v)),
        correlation: ctx.correlation,
      }),
      CREATE_DELIVERY_REFUSALS,
    )
  }
  async outcome(actor: Actor, id: string, version: number, v: DeliveryOutcome, ctx: Ctx) {
    const reach = await this.reach(actor, 'post_deliveries_id_outcome')
    return this.done(
      await this.store.outcome({
        id,
        version,
        value: v,
        principal: actor.principal,
        reach,
        key: ctx.key,
        requestHash: sha(
          'post_deliveries_id_outcome',
          actor.principal,
          id,
          String(version),
          JSON.stringify(v),
        ),
        correlation: ctx.correlation,
      }),
      OUTCOME_DELIVERY_REFUSALS,
    )
  }
}
