import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  APPLY_ADJUSTMENT_REFUSALS,
  AdjustmentNotFound,
  CREATE_ADJUSTMENT_REFUSALS,
} from '../../domain/errors/payments.errors'
import {
  adjustmentListing,
  type AdjustmentApply,
  type AdjustmentFilters,
  type NewAdjustment,
} from '../../domain/rules/adjustment.rules'
import type { AdjustmentDone, AdjustmentPort, AdjustmentReach } from '../ports/adjustment.port'
import { DomainError } from '../../../../shared/errors'

const sha = (...parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
type Ctx = { key: string; correlation: string }
const receiptOf = (
  out: AdjustmentDone,
  table: Record<string, ConstructorParameters<typeof DomainError>>,
) => {
  if (out.outcome === 'done' || out.outcome === 'replay')
    return (out as unknown as { receipt: { version: number } }).receipt
  throw new DomainError(...table[out.outcome])
}

/** Finance asks for refunds and balance adjustments; a Finance manager and the Super Admin both approve. */
export class AdjustmentService {
  constructor(
    private readonly store: AdjustmentPort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<AdjustmentReach> {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    return r
  }
  private common(actor: Actor, reach: AdjustmentReach, ctx: Ctx, hash: string) {
    return {
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: hash,
      correlation: ctx.correlation,
    }
  }
  async list(actor: Actor, page: Page, filters: AdjustmentFilters) {
    const r = await this.reach(actor, 'get_adjustments')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...x }) => x),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(adjustmentListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_adjustments_id')
    const x = await this.store.find(id, actor.principal, r)
    if (!x) throw new AdjustmentNotFound()
    return x
  }
  async create(actor: Actor, v: NewAdjustment, ctx: Ctx) {
    const reach = await this.reach(actor, 'post_adjustments')
    const hash = sha('post_adjustments', actor.principal, JSON.stringify(v))
    return receiptOf(
      await this.store.create({ ...this.common(actor, reach, ctx, hash), value: v }),
      CREATE_ADJUSTMENT_REFUSALS,
    )
  }
  async apply(actor: Actor, id: string, version: number, v: AdjustmentApply, ctx: Ctx) {
    const reach = await this.reach(actor, 'post_adjustments_id_apply')
    const hash = sha(
      'post_adjustments_id_apply',
      actor.principal,
      id,
      String(version),
      JSON.stringify(v),
    )
    return receiptOf(
      await this.store.apply({ ...this.common(actor, reach, ctx, hash), id, version, value: v }),
      APPLY_ADJUSTMENT_REFUSALS,
    )
  }
}
