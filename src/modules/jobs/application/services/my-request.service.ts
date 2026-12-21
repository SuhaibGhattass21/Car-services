import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { MY_REQUESTS_LISTING, MyRequestPort } from '../ports/my-request.port'
/** The customer's own requests, oldest change first. Staff notes and other vehicle data are never included. */
export class MyRequestService {
  constructor(private readonly store: MyRequestPort) {}
  async list(actor: Actor, page: Page) {
    if (actor.kind !== 'customer') throw new RoleDenied()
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
