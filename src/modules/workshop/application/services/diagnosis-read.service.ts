import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { DiagnosisNotFound, DiagnosisNotSubmitted } from '../../domain/errors/workshop.errors'
import { diagnosisListing, type DiagnosisFilters } from '../../domain/rules/diagnosis.rules'
import type { DiagnosisReadPort, WorkshopReach } from '../ports/diagnosis-read.port'

/** Diagnoses are read by the technical side and the workshop; cost only where the grant says so. */
export class DiagnosisReadService {
  constructor(
    private readonly store: DiagnosisReadPort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<WorkshopReach> {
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
  async list(actor: Actor, page: Page, filters: DiagnosisFilters) {
    const r = await this.reach(actor, 'get_diagnoses')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...d }) => d),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(diagnosisListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_diagnoses_id')
    const d = await this.store.find(id, actor.principal, r)
    if (!d) throw new DiagnosisNotFound()
    return d
  }
  async cost(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_diagnoses_id_cost')
    const c = await this.store.cost(id, actor.principal, r)
    if (!c) throw new DiagnosisNotFound()
    return c
  }
  async review(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_diagnoses_id_technical_review')
    const v = await this.store.review(id, actor.principal, r)
    if (!v) throw new DiagnosisNotFound()
    // A draft is still the author's own work, so there is nothing to review yet.
    if (v.state === 'draft') throw new DiagnosisNotSubmitted()
    return v
  }
}
