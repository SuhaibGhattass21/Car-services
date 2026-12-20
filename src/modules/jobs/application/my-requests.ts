import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'

export type MyRequest = {
  id: string
  ref: string
  priority: string
  method: string
  state: string
  preferred_at?: string
}
export const MY_REQUESTS_LISTING = 'my-requests'
export interface MyRequests {
  list(p: Page & { limit: number }, principal: string): Promise<(MyRequest & { mark: string })[]>
}
/** The customer's own requests, oldest change first. Staff notes and other vehicle data are never included. */
export class MyRequestService {
  constructor(private readonly store: MyRequests) {}
  async list(actor: Actor, page: Page) {
    if (actor.kind !== 'customer') throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, actor.principal)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...r }) => r),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(MY_REQUESTS_LISTING, page, last.mark, last.id)
          : undefined,
    }
  }
}
