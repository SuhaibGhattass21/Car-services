import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { WorkOrderNotFound } from '../../domain/errors/jobs.errors'
import { workOrderListing, type WorkOrderFilters } from '../../domain/rules/work-order.rules'
import type { WorkOrderReadPort } from '../ports/work-order-read.port'
import type { JobReach } from '../ports/job.port'

/** The executable scope of a job, read by the staff who run or check it. */
export class WorkOrderReadService {
  constructor(
    private readonly store: WorkOrderReadPort,
    private readonly auth: Authorizer,
  ) {}
  private async staff(actor: Actor, operation: string): Promise<JobReach> {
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
  async list(actor: Actor, page: Page, filters: WorkOrderFilters) {
    const r = await this.staff(actor, 'get_work_orders')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...w }) => w),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(workOrderListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.staff(actor, 'get_work_orders_id')
    const w = await this.store.find(id, actor.principal, r)
    if (!w) throw new WorkOrderNotFound()
    return w
  }
}
