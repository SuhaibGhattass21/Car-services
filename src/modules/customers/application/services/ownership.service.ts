import { OwnershipNotFound } from '../../domain/errors/customers.errors'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { ownershipListing, type OwnershipFilters } from '../../domain/rules/ownership.rules'
import { OwnershipReach, OwnershipPort } from '../ports/ownership.port'
/** Who owns, or owned, which vehicle, with the consent evidence behind each transfer. Staff only. */
export class OwnershipService {
  constructor(
    private readonly store: OwnershipPort,
    private readonly auth: Authorizer,
  ) {}
  private async staff(actor: Actor, operation: string): Promise<OwnershipReach> {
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
  async list(actor: Actor, page: Page, filters: OwnershipFilters) {
    const r = await this.staff(actor, 'get_ownerships')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...o }) => o),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(ownershipListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.staff(actor, 'get_ownerships_id')
    const o = await this.store.find(id, actor.principal, r)
    if (!o) throw new OwnershipNotFound()
    return o
  }
}
