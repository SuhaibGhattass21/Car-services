import type { Authorizer } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { partnerListing, type PartnerFilters } from '../../domain/rules/partner.rules'
import type { PartnerPort } from '../ports/partner.port'

/** Operations, Technical and the workshop search the partners that can take a piece of work. */
export class PartnerService {
  constructor(
    private readonly store: PartnerPort,
    private readonly auth: Authorizer,
  ) {}
  async list(actor: Actor, page: Page, filters: PartnerFilters) {
    // The directory is organization-wide, so any scope on the grant is enough.
    const scopes =
      actor.kind === 'customer'
        ? []
        : await this.auth.scopes(actor.principal, 'get_partners_availability')
    if (scopes.length === 0) throw new RoleDenied()
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...p }) => p),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(partnerListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
}
