import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { DispatchNotFound } from '../../domain/errors/dispatch.errors'
import { dispatchListing, type DispatchFilters } from '../../domain/rules/dispatch.rules'
import type { DispatchReadPort } from '../ports/dispatch-read.port'

/** Operations and Fleet read dispatches within their reach. */
export class DispatchReadService {
  constructor(
    private readonly store: DispatchReadPort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string) {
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
  async list(actor: Actor, page: Page, filters: DispatchFilters) {
    const r = await this.reach(actor, 'get_dispatches')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...d }) => d),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(dispatchListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_dispatches_id')
    const d = await this.store.find(id, actor.principal, r)
    if (!d) throw new DispatchNotFound()
    return d
  }
}
