import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { representationListing } from '../../domain/rules/representation.rules'
import { RepresentationPort } from '../ports/representation.port'
/** What a delegate may still act on. Revoked or withdrawn authorizations are not shown. */
export class RepresentationService {
  constructor(private readonly store: RepresentationPort) {}
  async list(actor: Actor, page: Page) {
    if (actor.kind !== 'customer') throw new RoleDenied()
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, actor.principal)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...r }) => r),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(representationListing(), page, last.mark, last.id)
          : undefined,
    }
  }
}
