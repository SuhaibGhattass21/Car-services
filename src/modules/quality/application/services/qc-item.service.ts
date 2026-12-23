import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { QcItemNotFound } from '../../domain/errors/quality.errors'
import { qcItemListing, type QcItemFilters } from '../../domain/rules/qc-item.rules'
import type { QcItemPort } from '../ports/qc-item.port'
import type { Reach } from '../ports/qc.port'

/** The result for each criterion of an inspection, read by the people whose jobs it covers. */
export class QcItemService {
  constructor(
    private readonly store: QcItemPort,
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
  async list(actor: Actor, page: Page, filters: QcItemFilters) {
    const r = await this.reach(actor, 'get_qc_items')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...i }) => i),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(qcItemListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_qc_items_id')
    const i = await this.store.find(id, actor.principal, r)
    if (!i) throw new QcItemNotFound()
    return i
  }
}
