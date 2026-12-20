import { encodeCursor, type Page } from '../../../shared/paging'
import { rosterListing, type Shift, type Window } from '../domain/roster'
import { requireScope, type Authorizer } from '../../../shared/authorizer'
import type { Actor } from '../../../shared/actor'

export interface Roster {
  /** The caller's own shifts overlapping the window, by start time. `mark` is the start for paging. */
  own(p: Page & { limit: number }, w: Window, self: string): Promise<(Shift & { mark: string })[]>
}
/** An employee's own working schedule. */
export class RosterService {
  constructor(
    private readonly store: Roster,
    private readonly auth: Authorizer,
  ) {}
  async mine(actor: Actor, page: Page, window: Window) {
    await requireScope(this.auth, actor, 'get_me_roster', 'own')
    const rows = await this.store.own({ ...page, limit: page.limit + 1 }, window, actor.principal)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...s }) => s),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(rosterListing(window), page, last.mark, last.id)
          : undefined,
    }
  }
}
