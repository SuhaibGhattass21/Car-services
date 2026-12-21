import { JobHoldNotFound } from '../../domain/errors/jobs.errors'
import { jobHoldRefusal } from '../../domain/errors/jobs.errors'
import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { jobHoldListing, type JobHoldFilters } from '../../domain/rules/job-hold.rules'
import { JobHoldReach, JobHoldPort } from '../ports/job-hold.port'
/** Independent blockers on a request, job or work order, cleared only by the department that owns them. */
export class JobHoldService {
  constructor(
    private readonly store: JobHoldPort,
    private readonly auth: Authorizer,
  ) {}
  private async staff(actor: Actor, operation: string): Promise<JobHoldReach> {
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
  async list(actor: Actor, page: Page, filters: JobHoldFilters) {
    const r = await this.staff(actor, 'get_job_holds')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...h }) => h),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(jobHoldListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.staff(actor, 'get_job_holds_id')
    const h = await this.store.find(id, actor.principal, r)
    if (!h) throw new JobHoldNotFound()
    return h
  }
  async clear(
    actor: Actor,
    id: string,
    v: { evidence: string },
    version: number,
    ctx: { key: string; correlation: string },
  ) {
    const reach = await this.staff(actor, 'post_job_holds_id_clear')
    const out = await this.store.clear({
      id,
      evidence: v.evidence,
      version,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_job_holds_id_clear', actor.principal, id, String(version), v.evidence].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw jobHoldRefusal(out.outcome)
  }
}
