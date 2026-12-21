import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { CustodyNotFound } from '../../domain/errors/custody.errors'
import { custodyListing, type CustodyFilters } from '../../domain/rules/custody.rules'
import type { CustodyReach, CustodyReadPort } from '../ports/custody-read.port'

/** Where a vehicle is in the company's possession, read by those whose jobs it covers. */
export class CustodyReadService {
  constructor(
    private readonly store: CustodyReadPort,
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
  async list(actor: Actor, page: Page, filters: CustodyFilters) {
    const r = await this.reach(actor, 'get_custodies')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...c }) => c),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(custodyListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_custodies_id')
    const c = await this.store.find(id, actor.principal, r)
    if (!c) throw new CustodyNotFound()
    return c
  }
}
