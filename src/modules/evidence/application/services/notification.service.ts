import { createHash } from 'node:crypto'
import type { Actor } from '../../../../shared/actor'
import { DomainError, RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { NOTIFICATION_REFUSALS } from '../../domain/errors/evidence.errors'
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
  async markRead(actor: Actor, id: string, ctx: { key: string; correlation: string }) {
    if (actor.kind !== 'customer') throw new RoleDenied()
    const out = await this.store.markRead({
      principal: actor.principal,
      id,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_notifications_id_read', actor.principal, id].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay')
      return (out as unknown as { receipt: { version: number } }).receipt
    throw new DomainError(...NOTIFICATION_REFUSALS[out.outcome])
  }
}
