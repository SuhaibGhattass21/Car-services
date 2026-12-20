import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'

export type MyJob = { id: string; ref: string; vehicle: string; closed_at?: string }
export const MY_JOBS_LISTING = 'my-jobs'
export interface MyJobs {
  list(p: Page & { limit: number }, principal: string): Promise<(MyJob & { mark: string })[]>
}
/** The customer's own jobs, newest change last. Status detail comes from the timeline, not here. */
export class MyJobService {
  constructor(private readonly store: MyJobs) {}
  async list(actor: Actor, page: Page) {
    if (actor.kind !== 'customer') throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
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
