import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { DomainError, RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  CashBatchNotFound,
  CREATE_CASH_BATCH_REFUSALS,
  SETTLE_CASH_BATCH_REFUSALS,
} from '../../domain/errors/payments.errors'
import {
  cashBatchListing,
  type CashBatchFilters,
  type CashBatchSettle,
  type NewCashBatch,
} from '../../domain/rules/cash-batch.rules'
import type { AdjustmentReach } from '../ports/adjustment.port'
import type { CashBatchDone, CashBatchPort } from '../ports/cash-batch.port'

const sha = (...parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
type Ctx = { key: string; correlation: string }
const receiptOf = (
  out: CashBatchDone,
  table: Record<string, ConstructorParameters<typeof DomainError>>,
) => {
  if (out.outcome === 'done' || out.outcome === 'replay')
    return (out as unknown as { receipt: { version: number } }).receipt
  throw new DomainError(...table[out.outcome])
}

/** Collectors hand in a day's cash; Finance settles it against what was received. */
export class CashBatchService {
  constructor(
    private readonly store: CashBatchPort,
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
  async list(actor: Actor, page: Page, filters: CashBatchFilters) {
    const r = await this.reach(actor, 'get_cash_batches')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...x }) => x),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(cashBatchListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_cash_batches_id')
    const x = await this.store.find(id, actor.principal, r)
    if (!x) throw new CashBatchNotFound()
    return x
  }
  async summary(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_cash_batches_id_summary')
    const x = await this.store.summary(id, actor.principal, r)
    if (!x) throw new CashBatchNotFound()
    return x
  }
  async create(actor: Actor, v: NewCashBatch, ctx: Ctx) {
    await this.reach(actor, 'post_cash_batches')
    const hash = sha('post_cash_batches', actor.principal, JSON.stringify(v))
    return receiptOf(
      await this.store.create({
        principal: actor.principal,
        key: ctx.key,
        requestHash: hash,
        correlation: ctx.correlation,
        value: v,
      }),
      CREATE_CASH_BATCH_REFUSALS,
    )
  }
  async settle(actor: Actor, id: string, version: number, v: CashBatchSettle, ctx: Ctx) {
    const reach = await this.reach(actor, 'post_cash_batches_id_settle')
    const hash = sha(
      'post_cash_batches_id_settle',
      actor.principal,
      id,
      String(version),
      JSON.stringify(v),
    )
    return receiptOf(
      await this.store.settle({
        principal: actor.principal,
        key: ctx.key,
        requestHash: hash,
        correlation: ctx.correlation,
        reach,
        id,
        version,
        value: v,
      }),
      SETTLE_CASH_BATCH_REFUSALS,
    )
  }
}
