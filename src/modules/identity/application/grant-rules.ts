import { createHash } from 'node:crypto'
import type { GrantRule, NewGrantRule } from '../domain/grant-rule'
import { encodeCursor, type Page } from '../../../shared/paging'
import { requireScope, type Authorizer } from '../../../shared/authorizer'
import type { Receipt } from '../../../shared/receipt'
import type { Actor } from '../../../shared/actor'
import { Denied } from '../../../shared/errors'

export type GrantOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | { outcome: 'conflict' | 'duplicate' | 'unknown_role' }
export interface GrantRules {
  list(p: Page & { role?: string }): Promise<(GrantRule & { mark: string })[]>
  find(id: string): Promise<GrantRule | null>
  create(i: {
    value: NewGrantRule
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<GrantOutcome>
}
/** Grant rule administration. Every operation needs an active grant with organization scope. */
export class GrantRuleService {
  constructor(
    private readonly store: GrantRules,
    private readonly auth: Authorizer,
    /** True for operation ids that exist in the contract. Supplied by the composition root. */
    private readonly knownOperation: (id: string) => boolean,
  ) {}
  async list(actor: Actor, page: Page & { role?: string }) {
    await requireScope(this.auth, actor, 'get_grant_rules', 'organization')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 })
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...g }) => g),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor('grant-rules|' + (page.role ?? ''), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    await requireScope(this.auth, actor, 'get_grant_rules_id', 'organization')
    const g = await this.store.find(id)
    if (!g) throw new Denied(404, 'NOT_FOUND', 'Grant rule not found')
    return g
  }
  async create(
    actor: Actor,
    value: NewGrantRule,
    ctx: { key: string; id: string; correlation: string },
  ) {
    await requireScope(this.auth, actor, 'post_grant_rules', 'organization')
    if (!this.knownOperation(value.operation))
      throw new Denied(422, 'UNKNOWN_OPERATION', 'The operation does not exist')
    const out = await this.store.create({
      value,
      id: ctx.id,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_grant_rules', value.role, value.operation, value.scope, value.active].join('\n'))
        .digest('hex'),
      receipt: {
        id: ctx.id,
        version: 1,
        state: value.active ? 'active' : 'inactive',
        correlation: ctx.correlation,
      },
      actor: actor.principal,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    if (out.outcome === 'conflict')
      throw new Denied(
        409,
        'IDEMPOTENCY_CONFLICT',
        'This request key was already used with different content',
      )
    if (out.outcome === 'duplicate')
      throw new Denied(
        409,
        'DUPLICATE_GRANT',
        'This role already has a rule for that operation and scope',
      )
    throw new Denied(422, 'UNKNOWN_ROLE', 'The role does not exist')
  }
}
