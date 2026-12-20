import { RoleDenied } from '../../../../shared/errors'
import { ApprovalNotFound } from '../../domain/errors/workflow.errors'
import { approvalRefusal } from '../../domain/errors/workflow.errors'
import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { approvalListing, type ApprovalFilters, type NewVote } from '../../domain/rules/approval.rules'
import { ApprovalReach, ApprovalPort } from '../ports/approval.port'
/** Immutable votes on a specific revision of a record. */
export class ApprovalService {
  constructor(
    private readonly store: ApprovalPort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<ApprovalReach> {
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
  async list(actor: Actor, page: Page, filters: ApprovalFilters) {
    const r = await this.reach(actor, 'get_approvals')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...a }) => a),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(approvalListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_approvals_id')
    const a = await this.store.find(id, actor.principal, r)
    if (!a) throw new ApprovalNotFound()
    return a
  }
  async vote(actor: Actor, v: NewVote, ctx: { key: string; id: string; correlation: string }) {
    await this.reach(actor, 'post_approvals')
    const out = await this.store.vote({
      value: v,
      id: ctx.id,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_approvals', actor.principal, JSON.stringify(v)].join('\n'))
        .digest('hex'),
      actor: actor.principal,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw approvalRefusal(out.outcome)
  }
}
