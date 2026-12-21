import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { MY_JOBS_LISTING, MyJobPort } from '../ports/my-job.port'
/** The customer's own jobs, newest change last. Status detail comes from the timeline, not here. */
export class MyJobService {
  constructor(private readonly store: MyJobPort) {}
  async list(actor: Actor, page: Page) {
    if (actor.kind !== 'customer') throw new RoleDenied()
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, actor.principal)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...j }) => j),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(MY_JOBS_LISTING, page, last.mark, last.id)
          : undefined,
    }
  }
}
