import { createHash } from 'node:crypto'
import type { Authorizer } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { createFleetUnitRefusal, FleetUnitNotFound } from '../../domain/errors/dispatch.errors'
import {
  fleetUnitListing,
  type FleetUnitFilters,
  type NewFleetUnit,
} from '../../domain/rules/fleet-unit.rules'
import type { FleetUnitPort } from '../ports/fleet-unit.port'

/** Fleet keeps the register of company service vehicles. The fleet is shared, so any granted scope covers all of it. */
export class FleetUnitService {
  constructor(
    private readonly store: FleetUnitPort,
    private readonly auth: Authorizer,
  ) {}
  private async allowed(actor: Actor, operation: string) {
    const s = actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    if (s.length === 0) throw new RoleDenied()
  }
  async list(actor: Actor, page: Page, filters: FleetUnitFilters) {
    await this.allowed(actor, 'get_fleet_units')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...u }) => u),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(fleetUnitListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    await this.allowed(actor, 'get_fleet_units_id')
    const u = await this.store.find(id)
    if (!u) throw new FleetUnitNotFound()
    return u
  }
  async create(actor: Actor, v: NewFleetUnit, ctx: { key: string; correlation: string }) {
    await this.allowed(actor, 'post_fleet_units')
    const out = await this.store.create({
      value: v,
      principal: actor.principal,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_fleet_units', actor.principal, JSON.stringify(v)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw createFleetUnitRefusal(out.outcome)
  }
}
