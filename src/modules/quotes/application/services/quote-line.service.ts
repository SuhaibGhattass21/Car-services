import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { QUOTATION_REFUSALS, refusalOf } from '../../domain/errors/quotes.errors'
import { projectLine, quoteLineListing, type QuoteLineFilter } from '../../domain/rules/quote-line.rules'
import type { QuoteLinePort } from '../ports/quote-line.port'

/** Finance reads the lines of quotations. Only organization-wide readers see cost and fee. */
export class QuoteLineService {
  constructor(
    private readonly store: QuoteLinePort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string) {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    return r
  }
  async list(actor: Actor, f: QuoteLineFilter, page: Page) {
    const r = await this.reach(actor, 'get_quote_lines')
    const rows = await this.store.list(f, { ...page, limit: page.limit + 1 }, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...x }) => projectLine(x, r.all)),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(quoteLineListing(f), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_quote_lines_id')
    const out = await this.store.read(id, actor.principal, r)
    if (!out) throw refusalOf(QUOTATION_REFUSALS, 'not_found')
    return projectLine(out, r.all)
  }
}
