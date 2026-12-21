import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { createDelayRefusal, DelayNotFound } from '../../domain/errors/dispatch.errors'
import { delayListing, type DelayFilters, type NewDelay } from '../../domain/rules/delay.rules'
import type { DelayPort } from '../ports/delay.port'
import type { JobReach } from '../ports/dispatch-create.port'

/** Delays that held up a job, documented by Operations. */
export class DelayService {
  constructor(
    private readonly store: DelayPort,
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
  async list(actor: Actor, page: Page, filters: DelayFilters) {
    const r = await this.staff(actor, 'get_delays')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...d }) => d),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(delayListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.staff(actor, 'get_delays_id')
    const d = await this.store.find(id, actor.principal, r)
    if (!d) throw new DelayNotFound()
    return d
  }
  async create(actor: Actor, v: NewDelay, ctx: { key: string; correlation: string }) {
    const reach = await this.staff(actor, 'post_delays')
    const out = await this.store.create({
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_delays', actor.principal, JSON.stringify(v)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw createDelayRefusal(out.outcome)
  }
}
