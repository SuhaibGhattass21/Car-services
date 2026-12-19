import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import type { Reach } from './answers'
import { submissionListing, type Submission, type SubmissionFilters } from '../domain/submission'

export interface Submissions {
  list(
    p: Page & { limit: number },
    f: SubmissionFilters,
    self: string,
    r: Reach,
  ): Promise<(Submission & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<Submission | null>
}
/** Read access to form submissions. Reach is the same as for their answers. */
export class SubmissionService {
  constructor(
    private readonly store: Submissions,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<Reach> {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('assigned') || scopes.includes('related'),
      own: scopes.includes('own'),
    }
    if (!r.all && !r.department && !r.assigned && !r.own)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    return r
  }
  async list(actor: Actor, page: Page, filters: SubmissionFilters) {
    const r = await this.reach(actor, 'get_submissions')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...s }) => s),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(submissionListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_submissions_id')
    // Out of reach looks the same as missing.
    const a = await this.store.find(id, actor.principal, r)
    if (!a) throw new Denied(404, 'NOT_FOUND', 'Submission not found')
    return a
  }
}
