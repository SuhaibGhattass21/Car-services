import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { ReportNotFound } from '../../domain/errors/evidence.errors'
import {
  NIL_ID,
  REPORTS,
  markOf,
  offsetOf,
  reportKnown,
  reportListing,
  type ReportQuery,
} from '../../domain/rules/report.rules'
import type { ReportPort } from '../ports/report.port'

/** Management reads aggregates within the access it already has; each row can be traced to its records. */
export class ReportService {
  constructor(
    private readonly store: ReportPort,
    private readonly auth: Authorizer,
  ) {}
  async read(actor: Actor, key: string, q: ReportQuery, page: Page) {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, 'get_reports_report')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
    // Only allow-listed keys exist, and only for someone who can already read what they summarise.
    if (!reportKnown(key)) throw new ReportNotFound()
    if (!(await this.auth.scopes(actor.principal, REPORTS[key].reads)).length) throw new RoleDenied()
    const offset = offsetOf(page.after)
    const rows = await this.store.run(
      key,
      q,
      actor.principal,
      reach,
      { ...page, limit: page.limit + 1 },
      offset,
    )
    const items = rows.slice(0, page.limit)
    return {
      items,
      next_cursor:
        rows.length > items.length
          ? encodeCursor(reportListing(key, q), page, markOf(offset + items.length), NIL_ID)
          : undefined,
    }
  }
}
