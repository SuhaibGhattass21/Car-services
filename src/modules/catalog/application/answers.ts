import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import { answerListing, type Answer, type AnswerFilters } from '../domain/answer'

/**
 * Which answers a caller may read. Answers belong to a submission, so reach follows the submission:
 * all of them, those tied to their department's work, those tied to work assigned to them, or their own.
 */
export type Reach = { all: boolean; department: boolean; assigned: boolean; own: boolean }
export interface Answers {
  list(
    p: Page & { limit: number },
    f: AnswerFilters,
    self: string,
    r: Reach,
  ): Promise<(Answer & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<Answer | null>
}
/** Read access to form answers, including "unknown" and "not applicable". */
export class AnswerService {
  constructor(
    private readonly store: Answers,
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
  async list(actor: Actor, page: Page, filters: AnswerFilters) {
    const r = await this.reach(actor, 'get_answers')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...a }) => a),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(answerListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_answers_id')
    // Out of reach looks the same as missing.
    const a = await this.store.find(id, actor.principal, r)
    if (!a) throw new Denied(404, 'NOT_FOUND', 'Answer not found')
    return a
  }
}
