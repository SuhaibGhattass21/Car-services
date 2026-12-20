import { PolicyNotFound } from '../../domain/errors/catalog.errors'
import { policyRefusal } from '../../domain/errors/catalog.errors'
import { createHash } from 'node:crypto'
import { requireScope, type Authorizer } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { policyListing, type NewPolicy, type PolicyFilters } from '../../domain/rules/policy.rules'
import { PolicyOutcome, PolicyPort } from '../ports/policy.port'
/** Fee and threshold policies. Super Admin and Finance read and approve, Super Admin retires. */
export class PolicyService {
  constructor(
    private readonly store: PolicyPort,
    private readonly auth: Authorizer,
  ) {}
  private done(out: PolicyOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw policyRefusal(out.outcome)
  }
  async list(actor: Actor, page: Page, filters: PolicyFilters) {
    await requireScope(this.auth, actor, 'get_policies', 'organization')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...p }) => p),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(policyListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    await requireScope(this.auth, actor, 'get_policies_id', 'organization')
    const p = await this.store.find(id)
    if (!p) throw new PolicyNotFound()
    return p
  }
  async create(actor: Actor, v: NewPolicy, ctx: { key: string; id: string; correlation: string }) {
    await requireScope(this.auth, actor, 'post_policies', 'organization')
    return this.done(
      await this.store.create({
        value: v,
        id: ctx.id,
        key: ctx.key,
        requestHash: createHash('sha256')
          .update(['post_policies', actor.principal, JSON.stringify(v)].join('\n'))
          .digest('hex'),
        receipt: { id: ctx.id, version: 1, state: 'draft', correlation: ctx.correlation },
        actor: actor.principal,
        correlation: ctx.correlation,
      }),
    )
  }
  async decide(
    actor: Actor,
    action: 'approve' | 'retire',
    id: string,
    version: number,
    v: { reason: string },
    ctx: { key: string; correlation: string },
  ) {
    const operation = action === 'approve' ? 'post_policies_id_approve' : 'post_policies_id_retire'
    await requireScope(this.auth, actor, operation, 'organization')
    return this.done(
      await this.store.decide({
        action,
        id,
        version,
        reason: v.reason,
        key: ctx.key,
        requestHash: createHash('sha256')
          .update([operation, actor.principal, id, String(version), v.reason].join('\n'))
          .digest('hex'),
        actor: actor.principal,
        correlation: ctx.correlation,
      }),
    )
  }
}
