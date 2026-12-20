import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import { jobListing, type Job, type JobFilters } from '../domain/job'

/** Which jobs a staff member reaches: all, those they coordinate, or those on tasks their department or they hold. */
export type JobReach = { all: boolean; department: boolean; assigned: boolean }
export interface Jobs {
  list(
    p: Page & { limit: number },
    f: JobFilters,
    self: string,
    r: JobReach,
  ): Promise<(Job & { mark: string })[]>
}
/** Confirmed engagements. Staff only. */
export class JobService {
  constructor(
    private readonly store: Jobs,
    private readonly auth: Authorizer,
  ) {}
  async list(actor: Actor, page: Page, filters: JobFilters) {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, 'get_jobs')
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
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
