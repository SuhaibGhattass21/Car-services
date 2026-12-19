import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import { transitionListing, type Transition, type TransitionFilters } from '../domain/transition'

/** Whose changes the caller may see, by who made them: everyone, their department, themselves, or direct reports. */
export type TransitionReach = { all: boolean; department: boolean; own: boolean; related: boolean }
export interface Transitions {
  list(
    p: Page & { limit: number },
    f: TransitionFilters,
    self: string,
    r: TransitionReach,
  ): Promise<(Transition & { mark: string })[]>
  find(id: string, self: string, r: TransitionReach): Promise<Transition | null>
}
/** Read-only history of state changes. Changes made by the system are visible to organization scope only. */
export class TransitionService {
  constructor(
    private readonly store: Transitions,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<TransitionReach> {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      own: scopes.includes('own') || scopes.includes('assigned'),
      related: scopes.includes('related'),
    }
    if (!r.all && !r.department && !r.own && !r.related)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    return r
  }
  async list(actor: Actor, page: Page, filters: TransitionFilters) {
    const r = await this.reach(actor, 'get_transitions')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...t }) => t),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(transitionListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_transitions_id')
    const t = await this.store.find(id, actor.principal, r)
    if (!t) throw new Denied(404, 'NOT_FOUND', 'Transition not found')
    return t
  }
}
