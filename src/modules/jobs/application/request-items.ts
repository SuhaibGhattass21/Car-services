import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import { requestItemListing, type RequestItem, type RequestItemFilters } from '../domain/request-item'

/** Which items a staff member reaches: all, or those of requests their department or they hold a task on. */
export type RequestItemReach = { all: boolean; department: boolean; assigned: boolean }
export interface RequestItems {
  list(
    p: Page & { limit: number },
    f: RequestItemFilters,
    self: string,
    r: RequestItemReach,
  ): Promise<(RequestItem & { mark: string })[]>
  find(id: string, self: string, r: RequestItemReach): Promise<RequestItem | null>
}
/** The services chosen on a request, with the intake answers pinned to them. Staff only. */
export class RequestItemService {
  constructor(
    private readonly store: RequestItems,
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
    if (!r.all && !r.department && !r.assigned)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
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
    if (!i) throw new Denied(404, 'NOT_FOUND', 'Request item not found')
    return i
  }
}
