import { RequestItemNotFound } from '../../domain/errors/jobs.errors'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { requestItemListing, type RequestItemFilters } from '../../domain/rules/request-item.rules'
import { RequestItemReach, RequestItemPort } from '../ports/request-item.port'
/** The services chosen on a request, with the intake answers pinned to them. Staff only. */
export class RequestItemService {
  constructor(
    private readonly store: RequestItemPort,
    private readonly auth: Authorizer,
  ) {}
  private async staff(actor: Actor, operation: string): Promise<RequestItemReach> {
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
  async list(actor: Actor, page: Page, filters: RequestItemFilters) {
    const r = await this.staff(actor, 'get_request_items')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...i }) => i),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(requestItemListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.staff(actor, 'get_request_items_id')
    const i = await this.store.find(id, actor.principal, r)
    if (!i) throw new RequestItemNotFound()
    return i
  }
}
