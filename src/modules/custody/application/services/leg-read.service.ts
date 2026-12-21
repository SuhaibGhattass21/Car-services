import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { LegNotFound } from '../../domain/errors/custody.errors'
import { legListing, type LegFilters } from '../../domain/rules/leg.rules'
import type { CustodyReach } from '../ports/custody-read.port'
import type { LegReadPort } from '../ports/leg-read.port'

/** Operations reads the movement legs of the jobs it reaches. */
export class LegReadService {
  constructor(
    private readonly store: LegReadPort,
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
  async list(actor: Actor, page: Page, filters: LegFilters) {
    const r = await this.reach(actor, 'get_legs')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...l }) => l),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(legListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_legs_id')
    const l = await this.store.find(id, actor.principal, r)
    if (!l) throw new LegNotFound()
    return l
  }
}
