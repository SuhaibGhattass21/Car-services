import type { Authorizer } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { fieldLegListing } from '../../domain/rules/field-leg.rules'
import type { FieldLegPort } from '../ports/field-leg.port'

/** A driver or engineer sees the journeys they are assigned to, and nothing else. */
export class FieldLegService {
  constructor(
    private readonly store: FieldLegPort,
    private readonly auth: Authorizer,
  ) {}
  async list(actor: Actor, page: Page) {
    const scopes =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, 'get_field_legs')
    if (scopes.length === 0) throw new RoleDenied()
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, actor.principal)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...l }) => l),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(fieldLegListing, page, last.mark, last.id)
          : undefined,
    }
  }
}
