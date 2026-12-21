import { createHash } from 'node:crypto'
import type { Authorizer } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { createFleetEventRefusal, FleetEventNotFound } from '../../domain/errors/dispatch.errors'
import {
  fleetEventListing,
  type FleetEventFilters,
  type NewFleetEvent,
} from '../../domain/rules/fleet-event.rules'
import type { FleetEventPort } from '../ports/fleet-event.port'

/** Fleet keeps the fuel, maintenance and breakdown history of its units. The fleet is shared, so any granted scope covers all of it. */
export class FleetEventService {
  constructor(
    private readonly store: FleetEventPort,
    private readonly auth: Authorizer,
  ) {}
  private async allowed(actor: Actor, operation: string) {
    const s = actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    if (s.length === 0) throw new RoleDenied()
  }
  async list(actor: Actor, page: Page, filters: FleetEventFilters) {
    await this.allowed(actor, 'get_fleet_events')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...e }) => e),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(fleetEventListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    await this.allowed(actor, 'get_fleet_events_id')
    const e = await this.store.find(id)
    if (!e) throw new FleetEventNotFound()
    return e
  }
  async create(actor: Actor, v: NewFleetEvent, ctx: { key: string; correlation: string }) {
    await this.allowed(actor, 'post_fleet_events')
    const out = await this.store.create({
      value: v,
      principal: actor.principal,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_fleet_events', actor.principal, JSON.stringify(v)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw createFleetEventRefusal(out.outcome)
  }
}
