import { createHash } from 'node:crypto'
import { requireScope, type Authorizer } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import { policyListing, type NewPolicy, type PolicyFilters, type PolicyRecord } from '../domain/policy'

export type PolicyOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome: 'conflict' | 'not_found' | 'stale' | 'invalid_state' | 'duplicate' | 'no_definition'
    }
export interface Policies {
  list(p: Page & { limit: number }, f: PolicyFilters): Promise<(PolicyRecord & { mark: string })[]>
  find(id: string): Promise<PolicyRecord | null>
  create(i: {
    value: NewPolicy
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<PolicyOutcome>
  decide(i: {
    action: 'approve' | 'retire'
    id: string
    version: number
    reason: string
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<PolicyOutcome>
}
const REFUSALS: Record<string, [404 | 409 | 412 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Policy not found'],
  stale: [412, 'STALE_VERSION', 'The policy changed since you read it'],
  invalid_state: [409, 'INVALID_STATE', 'The policy is not in a state that allows this'],
  duplicate: [409, 'DUPLICATE_POLICY', 'That family, scope and revision already exists'],
  no_definition: [
    422,
    'NO_FAMILY_DEFINITION',
    'Only price policies can be approved until a reviewed definition exists for other families',
  ],
}
/** Fee and threshold policies. Super Admin and Finance read and approve, Super Admin retires. */
export class PolicyService {
  constructor(
    private readonly store: Policies,
    private readonly auth: Authorizer,
  ) {}
  private done(out: PolicyOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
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
    if (!p) throw new Denied(404, 'NOT_FOUND', 'Policy not found')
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
