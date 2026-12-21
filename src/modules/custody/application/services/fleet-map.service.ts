import type { Actor } from '../../../../shared/actor'
import type { Authorizer } from '../../../../shared/authorizer'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  fleetMapListing,
  STALE_AFTER_SECONDS,
  type FleetMapFilter,
} from '../../domain/rules/fleet-map.rules'
import type { FleetMapPort } from '../ports/fleet-map.port'

/** Operations sees where every unit last was, and how much to trust it. */
export class FleetMapService {
  constructor(
    private readonly store: FleetMapPort,
    private readonly auth: Authorizer,
  ) {}
  async list(actor: Actor, page: Page, filter: FleetMapFilter) {
    const scopes =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, 'get_fleet_map')
    if (scopes.length === 0) throw new RoleDenied()
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filter, STALE_AFTER_SECONDS)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...p }) => p),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(fleetMapListing(filter), page, last.mark, last.subject)
          : undefined,
    }
  }
}
