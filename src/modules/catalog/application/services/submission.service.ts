import { SubmissionNotFound } from '../../domain/errors/catalog.errors'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import type { Reach } from '../ports/answer.port'
import { submissionListing, type SubmissionFilters } from '../../domain/rules/submission.rules'
import { SubmissionPort } from '../ports/submission.port'
/** Read access to form submissions. Reach is the same as for their answers. */
export class SubmissionService {
  constructor(
    private readonly store: SubmissionPort,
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
    if (!r.all && !r.department && !r.assigned && !r.own) throw new RoleDenied()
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
    if (!a) throw new SubmissionNotFound()
    return a
  }
}
