import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { TriageNotFound } from '../../domain/errors/jobs.errors'
import { triageListing, type TriageFilters } from '../../domain/rules/triage.rules'
import type { TriagePort } from '../ports/triage.port'
import type { RequestReach } from '../ports/request.port'

/** What the caller said about a breakdown, and whether Operations verified it. Staff only. */
export class TriageService {
  constructor(
    private readonly store: TriagePort,
    private readonly auth: Authorizer,
  ) {}
  private async staff(actor: Actor, operation: string): Promise<RequestReach> {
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
  async list(actor: Actor, page: Page, filters: TriageFilters) {
    const r = await this.staff(actor, 'get_triages')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...t }) => t),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(triageListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.staff(actor, 'get_triages_id')
    const t = await this.store.find(id, actor.principal, r)
    if (!t) throw new TriageNotFound()
    return t
  }
}
