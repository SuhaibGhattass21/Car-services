import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { JobNotFound } from '../../domain/errors/evidence.errors'
import { timelineListing } from '../../domain/rules/timeline.rules'
import type { TimelinePort } from '../ports/timeline.port'

/** The customer-facing status of a job is its published milestones, never an internal state. */
export class TimelineService {
  constructor(private readonly store: TimelinePort) {}
  async list(actor: Actor, job: string, page: Page) {
    if (actor.kind !== 'customer') throw new RoleDenied()
    const rows = await this.store.list(job, actor.principal, { ...page, limit: page.limit + 1 })
    if (!rows) throw new JobNotFound()
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...m }) => m),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(timelineListing(job), page, last.mark, last.id)
          : undefined,
    }
  }
}
