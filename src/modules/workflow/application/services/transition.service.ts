import { RoleDenied } from '../../../../shared/errors'
import { TransitionNotFound } from '../../domain/errors/workflow.errors'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { transitionListing, type TransitionFilters } from '../../domain/rules/transition.rules'
import { TransitionReach, TransitionPort } from '../ports/transition.port'
/** Read-only history of state changes. Changes made by the system are visible to organization scope only. */
export class TransitionService {
  constructor(
    private readonly store: TransitionPort,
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
    if (!r.all && !r.department && !r.own && !r.related) throw new RoleDenied()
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
    if (!t) throw new TransitionNotFound()
    return t
  }
}
