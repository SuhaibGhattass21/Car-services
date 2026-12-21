import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { itemsOfRequestListing } from '../../domain/rules/request-item.rules'
import { RequestNotFound } from '../../domain/errors/jobs.errors'
import type { ItemsOfRequestPort, ItemsViewer } from '../ports/items-of-request.port'

/** The services chosen on one request. The owner, a representative with a current authorization and staff in reach see them. */
export class ItemsOfRequestService {
  constructor(
    private readonly store: ItemsOfRequestPort,
    private readonly auth: Authorizer,
  ) {}
  async list(actor: Actor, request: string, page: Page) {
    let who: ItemsViewer = { customer: true }
    if (actor.kind !== 'customer') {
      const scopes: Scope[] = await this.auth.scopes(actor.principal, 'get_requests_id_items')
      const staff = {
        all: scopes.includes('organization'),
        department: scopes.includes('department'),
        assigned: scopes.includes('own') || scopes.includes('assigned'),
      }
      if (!staff.all && !staff.department && !staff.assigned) throw new RoleDenied()
      who = { staff }
    }
    const rows = await this.store.list(request, { ...page, limit: page.limit + 1 }, actor.principal, who)
    if (rows === null) throw new RequestNotFound()
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...i }) => i),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(itemsOfRequestListing(request), page, last.mark, last.id)
          : undefined,
    }
  }
}
