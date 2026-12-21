import { FeeComponentNotFound } from '../../domain/errors/jobs.errors'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { feeComponentListing, type FeeComponentFilters } from '../../domain/rules/fee-component.rules'
import { FeeComponentReach, FeeComponentPort } from '../ports/fee-component.port'
/** The disclosed charge items of a fee offer. Staff only. */
export class FeeComponentService {
  constructor(
    private readonly store: FeeComponentPort,
    private readonly auth: Authorizer,
  ) {}
  private async staff(actor: Actor, operation: string): Promise<FeeComponentReach> {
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
  async list(actor: Actor, page: Page, filters: FeeComponentFilters) {
    const r = await this.staff(actor, 'get_fee_components')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...c }) => c),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(feeComponentListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.staff(actor, 'get_fee_components_id')
    const c = await this.store.find(id, actor.principal, r)
    if (!c) throw new FeeComponentNotFound()
    return c
  }
}
