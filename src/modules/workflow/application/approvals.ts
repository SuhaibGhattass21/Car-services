import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import { approvalListing, type Approval, type ApprovalFilters, type NewVote } from '../domain/approval'

export type ApprovalReach = { all: boolean; department: boolean; own: boolean; related: boolean }
export type ApprovalOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'unknown_target'
        | 'stale_revision'
        | 'no_capacity'
        | 'two_capacities'
        | 'capacity_not_allowed'
        | 'own_work'
        | 'already_voted'
    }
export interface Approvals {
  list(
    p: Page & { limit: number },
    f: ApprovalFilters,
    self: string,
    r: ApprovalReach,
  ): Promise<(Approval & { mark: string })[]>
  find(id: string, self: string, r: ApprovalReach): Promise<Approval | null>
  vote(i: {
    value: NewVote
    id: string
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<ApprovalOutcome>
}
const REFUSALS: Record<string, [403 | 409 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  unknown_target: [422, 'UNKNOWN_TARGET', 'The record to vote on does not exist'],
  stale_revision: [
    409,
    'STALE_REVISION',
    'The record changed since you read it, so the vote does not apply',
  ],
  no_capacity: [403, 'NO_CAPACITY', 'Your roles do not carry a voting capacity'],
  two_capacities: [403, 'AMBIGUOUS_CAPACITY', 'Your roles carry more than one voting capacity'],
  capacity_not_allowed: [403, 'CAPACITY_NOT_ALLOWED', 'Your capacity cannot vote on this action'],
  own_work: [422, 'OWN_WORK', 'You cannot vote on work you hold yourself'],
  already_voted: [409, 'ALREADY_VOTED', 'You have already voted on this record, revision and action'],
}
/** Immutable votes on a specific revision of a record. */
export class ApprovalService {
  constructor(
    private readonly store: Approvals,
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
    if (!r.all && !r.department && !r.own && !r.related)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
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
    if (!a) throw new Denied(404, 'NOT_FOUND', 'Approval not found')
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
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
