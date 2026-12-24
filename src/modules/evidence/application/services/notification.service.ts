import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { MY_NOTIFICATIONS_LISTING } from '../../domain/rules/notification.rules'
import type { NotificationPort } from '../ports/notification.port'

/** A registered customer reads the messages sent to them. */
export class NotificationService {
  constructor(private readonly store: NotificationPort) {}
  async listMine(actor: Actor, page: Page) {
    if (actor.kind !== 'customer') throw new RoleDenied()
    const rows = await this.store.listMine(actor.principal, { ...page, limit: page.limit + 1 })
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...n }) => n),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(MY_NOTIFICATIONS_LISTING, page, last.mark, last.id)
          : undefined,
    }
  }
}
