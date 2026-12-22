import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { MovementNotFound } from '../../domain/errors/procurement.errors'
import { movementListing, type MovementFilters } from '../../domain/rules/movement.rules'
import type { MovementPort } from '../ports/movement.port'
import type { Reach } from '../ports/purchase.port'

/** Procurement reads the receipts, issues, returns and replacements of the purchases it reaches. */
export class MovementService {
  constructor(
    private readonly store: MovementPort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<Reach> {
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
  async list(actor: Actor, page: Page, filters: MovementFilters) {
    const r = await this.reach(actor, 'get_movements')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...m }) => m),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(movementListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_movements_id')
    const m = await this.store.find(id, actor.principal, r)
    if (!m) throw new MovementNotFound()
    return m
  }
}
