import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import { representationListing, type Representation } from '../domain/representation'

export interface Representations {
  list(p: Page & { limit: number }, delegate: string): Promise<(Representation & { mark: string })[]>
}
/** What a delegate may still act on. Revoked or withdrawn authorizations are not shown. */
export class RepresentationService {
  constructor(private readonly store: Representations) {}
  async list(actor: Actor, page: Page) {
    if (actor.kind !== 'customer') throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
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
