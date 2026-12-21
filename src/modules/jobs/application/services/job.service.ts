import { JobNotFound } from '../../domain/errors/jobs.errors'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { jobListing, type JobFilters } from '../../domain/rules/job.rules'
import { JobReach, JobPort } from '../ports/job.port'
/** Confirmed engagements. Staff only. */
export class JobService {
  constructor(
    private readonly store: JobPort,
    private readonly auth: Authorizer,
  ) {}
  private async staff(actor: Actor, operation: string): Promise<JobReach> {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    return r
  }
  async read(actor: Actor, id: string) {
    const r = await this.staff(actor, 'get_jobs_id')
    const j = await this.store.find(id, actor.principal, r)
    if (!j) throw new JobNotFound()
    return j
  }
  async list(actor: Actor, page: Page, filters: JobFilters) {
    const r = await this.staff(actor, 'get_jobs')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...j }) => j),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(jobListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
}
