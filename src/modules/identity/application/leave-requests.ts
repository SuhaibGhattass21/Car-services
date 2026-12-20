import { createHash } from 'node:crypto'
import { leaveListing, type Leave, type LeaveFilters, type NewLeave } from '../domain/leave'
import { encodeCursor, type Page } from '../../../shared/paging'
import type { Authorizer, Scope } from '../../../shared/authorizer'
import type { Receipt } from '../../../shared/receipt'
import type { Actor } from '../../../shared/actor'
import { Denied } from '../../../shared/errors'

/** Which requests a caller may read: all, their department's, their direct reports', or their own. */
export type Reach = { all: boolean; department: boolean; reports: boolean; own: boolean }
export type LeaveOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'not_found'
        | 'not_yours'
        | 'unknown_staff'
        | 'overlap'
        | 'stale'
        | 'invalid_state'
        | 'self_review'
    }
type Write = {
  id: string
  version: number
  key: string
  requestHash: string
  actor: string
  correlation: string
}
export interface LeaveBook {
  list(
    p: Page & { limit: number },
    f: LeaveFilters,
    self: string,
    r: Reach,
  ): Promise<(Leave & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<Leave | null>
  create(i: {
    value: NewLeave
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    onBehalf: boolean
    actor: string
    correlation: string
  }): Promise<LeaveOutcome>
  decide(i: Write & { decision: 'approve' | 'reject'; reason?: string }): Promise<LeaveOutcome>
  withdraw(i: Write & { reason: string }): Promise<LeaveOutcome>
}
const REFUSALS: Record<string, [403 | 404 | 409 | 412 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Leave request not found'],
  not_yours: [403, 'ROLE_DENIED', 'You can only request leave for yourself'],
  unknown_staff: [422, 'UNKNOWN_STAFF', 'The staff member does not exist or is inactive'],
  overlap: [409, 'OVERLAPPING_LEAVE', 'There is already a pending or approved request in that period'],
  stale: [412, 'STALE_VERSION', 'The request changed. Reload it and try again'],
  invalid_state: [409, 'INVALID_STATE', 'Only a pending request can be decided or withdrawn'],
  self_review: [422, 'SELF_REVIEW', 'You cannot decide your own request'],
}
const sha = (parts: unknown[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
const finish = (o: LeaveOutcome) => {
  if (o.outcome === 'done' || o.outcome === 'replay') return o.receipt
  const [status, code, message] = REFUSALS[o.outcome]
  throw new Denied(status, code, message)
}

/** Leave requests. Staff ask and withdraw, direct managers decide. */
export class LeaveService {
  constructor(
    private readonly store: LeaveBook,
    private readonly auth: Authorizer,
    private readonly now: () => number = Date.now,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<Reach> {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      reports: scopes.includes('related') || scopes.includes('assigned'),
      own: scopes.includes('own'),
    }
    if (!r.all && !r.department && !r.reports && !r.own)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    return r
  }
  async list(actor: Actor, page: Page, filters: LeaveFilters) {
    const r = await this.reach(actor, 'get_leave_requests')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...l }) => l),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(leaveListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_leave_requests_id')
    const l = await this.store.find(id, actor.principal, r)
    if (!l) throw new Denied(404, 'NOT_FOUND', 'Leave request not found')
    return l
  }
  async create(actor: Actor, v: NewLeave, ctx: { key: string; id: string; correlation: string }) {
    const r = await this.reach(actor, 'post_leave_requests')
    // Department and report scopes make no sense for asking. Own asks for oneself, organization for anyone.
    if (!r.all && !r.own) throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    if (Date.parse(v.ends) <= this.now())
      throw new Denied(422, 'PERIOD_ENDED', 'The leave period has already ended')
    return finish(
      await this.store.create({
        value: v,
        id: ctx.id,
        key: ctx.key,
        requestHash: sha(['post_leave_requests', v.staff, v.starts, v.ends, v.category, v.reason ?? '']),
        receipt: { id: ctx.id, version: 1, state: 'pending', correlation: ctx.correlation },
        onBehalf: r.all,
        actor: actor.principal,
        correlation: ctx.correlation,
      }),
    )
  }
  private write(
    actor: Actor,
    id: string,
    version: number,
    ctx: { key: string; correlation: string },
    op: string,
    parts: unknown[],
  ) {
    return {
      id,
      version,
      key: ctx.key,
      requestHash: sha([op, id, version, ...parts]),
      actor: actor.principal,
      correlation: ctx.correlation,
    }
  }
  async decide(
    actor: Actor,
    id: string,
    version: number,
    v: { decision: 'approve' | 'reject'; reason?: string },
    ctx: { key: string; correlation: string },
  ) {
    // Any grant lets a manager try. The store insists on a direct management relationship.
    await this.reach(actor, 'post_leave_requests_id_decide')
    return finish(
      await this.store.decide({
        ...this.write(actor, id, version, ctx, 'post_leave_requests_id_decide', [
          v.decision,
          v.reason ?? '',
        ]),
        ...v,
      }),
    )
  }
  async withdraw(
    actor: Actor,
    id: string,
    version: number,
    v: { reason: string },
    ctx: { key: string; correlation: string },
  ) {
    const r = await this.reach(actor, 'post_leave_requests_id_withdraw')
    if (!r.own) throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    return finish(
      await this.store.withdraw({
        ...this.write(actor, id, version, ctx, 'post_leave_requests_id_withdraw', [v.reason]),
        ...v,
      }),
    )
  }
}
