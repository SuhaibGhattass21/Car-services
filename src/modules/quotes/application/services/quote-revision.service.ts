import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { JobNotFound } from '../../domain/errors/quotes.errors'
import { quoteRevisionListing } from '../../domain/rules/quote-revision.rules'
import type { QuoteRevisionPort } from '../ports/quote-revision.port'

/** Technical, Operations and Finance follow a job's quotation drafts and revisions. */
export class QuoteRevisionService {
  constructor(
    private readonly store: QuoteRevisionPort,
    private readonly auth: Authorizer,
  ) {}
  async list(actor: Actor, job: string, page: Page) {
    const scopes: Scope[] =
      actor.kind === 'customer'
        ? []
        : await this.auth.scopes(actor.principal, 'get_jobs_id_quote_revisions')
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    const rows = await this.store.list(job, { ...page, limit: page.limit + 1 }, actor.principal, r)
    if (!rows) throw new JobNotFound()
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...x }) => x),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(quoteRevisionListing(job), page, last.mark, last.id)
          : undefined,
    }
  }
}
