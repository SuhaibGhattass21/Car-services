import { createHash } from 'node:crypto'
import {
  delegationListing,
  type Delegation,
  type DelegationFilters,
  type NewDelegation,
} from '../domain/delegation'
import { encodeCursor, type Page } from '../../../shared/paging'
import type { Authorizer, Scope } from '../../../shared/authorizer'
import type { Receipt } from '../../../shared/receipt'
import type { Actor } from '../../../shared/actor'
import { Denied } from '../../../shared/errors'

/** Which delegations a caller may read: all, their department's, or those they give or hold. */
export type Reach = { all: boolean; department: boolean; own: boolean }
export type DelegationOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'unknown_department'
        | 'unknown_manager'
        | 'manager_elsewhere'
        | 'unknown_delegate'
        | 'overlap'
    }
export interface Delegations {
  list(
    p: Page & { limit: number },
    f: DelegationFilters,
    self: string,
    r: Reach,
  ): Promise<(Delegation & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<Delegation | null>
  create(i: {
    value: NewDelegation
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<DelegationOutcome>
}
const REFUSALS: Record<string, [409 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  unknown_department: [422, 'UNKNOWN_DEPARTMENT', 'The department does not exist or is inactive'],
  unknown_manager: [422, 'UNKNOWN_MANAGER', 'The manager does not exist or is inactive'],
  manager_elsewhere: [422, 'MANAGER_NOT_IN_DEPARTMENT', 'The manager does not belong to the department'],
  unknown_delegate: [422, 'UNKNOWN_DELEGATE', 'The delegate does not exist or is inactive'],
  overlap: [409, 'OVERLAPPING_DELEGATION', 'That manager already has a delegation in this period'],
}
const sha = (parts: unknown[]) => createHash('sha256').update(parts.join('\n')).digest('hex')

/** Acting-manager delegations. Reads follow the grant's scope; creating needs organization scope. */
export class DelegationService {
  constructor(
    private readonly store: Delegations,
    private readonly auth: Authorizer,
    private readonly now: () => number = Date.now,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<Reach> {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      own: scopes.includes('own'),
    }
    if (!r.all && !r.department && !r.own)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    return r
  }
  async list(actor: Actor, page: Page, filters: DelegationFilters) {
    const r = await this.reach(actor, 'get_delegations')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...d }) => d),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(delegationListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_delegations_id')
    const d = await this.store.find(id, actor.principal, r)
    if (!d) throw new Denied(404, 'NOT_FOUND', 'Delegation not found')
    return d
  }
  async create(actor: Actor, v: NewDelegation, ctx: { key: string; id: string; correlation: string }) {
    const r = await this.reach(actor, 'post_delegations')
    if (!r.all) throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    // A delegation that has already ended would never act, so it is refused rather than stored.
    if (Date.parse(v.ends) <= this.now())
      throw new Denied(422, 'PERIOD_ENDED', 'The delegation period has already ended')
    const out = await this.store.create({
      value: v,
      id: ctx.id,
      key: ctx.key,
      requestHash: sha([
        'post_delegations',
        v.department,
        v.manager,
        v.delegate,
        v.starts,
        v.ends,
        v.reason,
      ]),
      receipt: {
        id: ctx.id,
        version: 1,
        state: Date.parse(v.starts) <= this.now() ? 'active' : 'scheduled',
        correlation: ctx.correlation,
      },
      actor: actor.principal,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
