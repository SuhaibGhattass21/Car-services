import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { JobNotFound } from '../../domain/errors/quotes.errors'
import { estimateListing } from '../../domain/rules/estimate.rules'
import type { EstimatePort } from '../ports/estimate.port'

/** Finance reads the validated estimates it will price a quote from. */
export class EstimateService {
  constructor(
    private readonly store: EstimatePort,
    private readonly auth: Authorizer,
  ) {}
  async list(actor: Actor, job: string, page: Page) {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, 'get_jobs_id_estimates')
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
          ? encodeCursor(estimateListing(job), page, last.mark, last.id)
          : undefined,
    }
  }
}
