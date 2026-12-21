import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { TrackingNotFound } from '../../domain/errors/custody.errors'
import {
  positionListing,
  trackingListing,
  type PositionRange,
  type TrackingFilters,
} from '../../domain/rules/tracking.rules'
import type { CustodyReach } from '../ports/custody-read.port'
import type { TrackingReadPort } from '../ports/tracking-read.port'

/** Operations and Fleet read tracking bindings and the trails they collected. */
export class TrackingReadService {
  constructor(
    private readonly store: TrackingReadPort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<CustodyReach> {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    return r
  }
  async list(actor: Actor, page: Page, filters: TrackingFilters) {
    const r = await this.reach(actor, 'get_tracking')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...t }) => t),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(trackingListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_tracking_id')
    const t = await this.store.find(id, actor.principal, r)
    if (!t) throw new TrackingNotFound()
    return t
  }
  async positions(actor: Actor, id: string, range: PositionRange, page: Page) {
    const r = await this.reach(actor, 'get_tracking_id_positions')
    const rows = await this.store.positions(
      id,
      range,
      { ...page, limit: page.limit + 1 },
      actor.principal,
      r,
    )
    if (!rows) throw new TrackingNotFound()
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...p }) => p),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(positionListing(id, range), page, last.mark, last.id)
          : undefined,
    }
  }
}
