import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import { jobHoldListing, type JobHold, type JobHoldFilters } from '../domain/job-hold'

/** Which holds a staff member reaches: all, those their department owns, or those on tasks their department or they hold. */
export type JobHoldReach = { all: boolean; department: boolean; assigned: boolean }
export type JobHoldRefusal = 'conflict' | 'not_found' | 'stale' | 'not_owner' | 'cleared' | 'work_closed'
export type JobHoldOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: JobHoldRefusal }
export interface JobHolds {
  list(
    p: Page & { limit: number },
    f: JobHoldFilters,
    self: string,
    r: JobHoldReach,
  ): Promise<(JobHold & { mark: string })[]>
  find(id: string, self: string, r: JobHoldReach): Promise<JobHold | null>
  clear(i: {
    id: string
    evidence: string
    version: number
    principal: string
    reach: JobHoldReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<JobHoldOutcome>
}
const REFUSALS: Record<JobHoldRefusal, [403 | 404 | 409 | 412, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Job hold not found'],
  stale: [412, 'STALE_VERSION', 'The hold changed since you read it'],
  not_owner: [403, 'NOT_OWNING_DEPARTMENT', 'Only the department that owns this hold can clear it'],
  cleared: [409, 'ALREADY_CLEARED', 'This hold is already cleared'],
  work_closed: [409, 'WORK_CLOSED', 'The job or request is already closed'],
}
/** Independent blockers on a request, job or work order, cleared only by the department that owns them. */
export class JobHoldService {
  constructor(
    private readonly store: JobHolds,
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
    if (!r.all && !r.department && !r.assigned)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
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
    if (!h) throw new Denied(404, 'NOT_FOUND', 'Job hold not found')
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
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
