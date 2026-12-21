import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { JobNotFound } from '../../domain/errors/workshop.errors'
import { sourcingListing } from '../../domain/rules/sourcing.rules'
import type { JobSourcingPort } from '../ports/job-sourcing.port'

/** Finance and Procurement see the supplier offers that can price a job's parts. */
export class JobSourcingService {
  constructor(
    private readonly store: JobSourcingPort,
    private readonly auth: Authorizer,
  ) {}
  async list(actor: Actor, job: string, page: Page) {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, 'get_jobs_id_sourcing')
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    const rows = await this.store.offers(job, { ...page, limit: page.limit + 1 }, actor.principal, r)
    if (!rows) throw new JobNotFound()
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...o }) => o),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(sourcingListing(job), page, last.mark, last.id)
          : undefined,
    }
  }
}
