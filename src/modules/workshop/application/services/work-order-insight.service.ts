import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { WorkNotAuthorized, WorkOrderNotFound } from '../../domain/errors/workshop.errors'
import {
  feedbackListing,
  specificationListing,
  type FeedbackFilters,
} from '../../domain/rules/work-order-action.rules'
import type { WorkshopReach } from '../ports/diagnosis-read.port'
import type { WorkOrderInsightPort } from '../ports/work-order-insight.port'

/** Designated readers see the workshop's feedback; the technical side and procurement see what is to be done. */
export class WorkOrderInsightService {
  constructor(
    private readonly store: WorkOrderInsightPort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string) {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, operation)
    const r: WorkshopReach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    return r
  }
  async feedback(actor: Actor, work: string, page: Page, filters: FeedbackFilters) {
    const r = await this.reach(actor, 'get_work_orders_id_feedback')
    const rows = await this.store.feedback(
      work,
      { ...page, limit: page.limit + 1 },
      filters,
      actor.principal,
      r,
    )
    if (!rows) throw new WorkOrderNotFound()
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...x }) => x),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(feedbackListing(work, filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async specification(actor: Actor, work: string, page: Page) {
    const r = await this.reach(actor, 'get_work_orders_id_specification')
    const out = await this.store.specification(
      work,
      { ...page, limit: page.limit + 1 },
      actor.principal,
      r,
    )
    if (!out) throw new WorkOrderNotFound()
    // Nothing is to be done until the work order is authorized.
    if (out.state === 'pending') throw new WorkNotAuthorized()
    const items = out.lines.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...x }) => x),
      next_cursor:
        out.lines.length > items.length && last
          ? encodeCursor(specificationListing(work), page, last.mark, last.id)
          : undefined,
    }
  }
}
