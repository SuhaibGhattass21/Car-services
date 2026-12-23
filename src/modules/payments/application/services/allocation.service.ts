import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { AllocationNotFound } from '../../domain/errors/payments.errors'
import { allocationListing, type AllocationFilters } from '../../domain/rules/allocation.rules'
import type { AdjustmentReach } from '../ports/adjustment.port'
import type { AllocationPort } from '../ports/allocation.port'

/** Finance reads how verified funds were applied to charges. */
export class AllocationService {
  constructor(
    private readonly store: AllocationPort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<AdjustmentReach> {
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
  async list(actor: Actor, page: Page, filters: AllocationFilters) {
    const r = await this.reach(actor, 'get_allocations')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...x }) => x),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(allocationListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_allocations_id')
    const x = await this.store.find(id, actor.principal, r)
    if (!x) throw new AllocationNotFound()
    return x
  }
}
