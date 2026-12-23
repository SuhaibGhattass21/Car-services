import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { MY_CASES_LISTING } from '../../domain/rules/case.rules'
import type { MyCasePort } from '../ports/my-case.port'

/** The customer's own support cases, oldest change first. */
export class MyCaseService {
  constructor(private readonly store: MyCasePort) {}
  async list(actor: Actor, page: Page) {
    if (actor.kind !== 'customer') throw new RoleDenied()
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, actor.principal)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...c }) => c),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(MY_CASES_LISTING, page, last.mark, last.id)
          : undefined,
    }
  }
}
