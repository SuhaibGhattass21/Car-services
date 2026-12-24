import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  APPROVE_SETTLEMENT_REFUSALS,
  CREATE_SETTLEMENT_REFUSALS,
  PAY_SETTLEMENT_REFUSALS,
  REVERSE_SETTLEMENT_REFUSALS,
  SettlementNotFound,
  refusalOf,
} from '../../domain/errors/finance.errors'
import {
  settlementListing,
  type NewSettlement,
  type SettlementFilters,
  type SettlementPayment,
  type SettlementReversal,
} from '../../domain/rules/settlement.rules'
import type { ExpenseReach } from '../ports/expense.port'
import type { SettlementDone, SettlementPort } from '../ports/settlement.port'

const sha = (...parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
type Ctx = { key: string; correlation: string }
const receiptOf = (out: SettlementDone, table: Parameters<typeof refusalOf>[0]) => {
  if (out.outcome === 'done' || out.outcome === 'replay')
    return (out as unknown as { receipt: { version: number } }).receipt
  throw refusalOf(table, out.outcome)
}

/** Money paid out to partners: Finance prepares and pays, a Finance manager approves and reverses. */
export class SettlementService {
  constructor(
    private readonly store: SettlementPort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<ExpenseReach> {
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
  private common(actor: Actor, reach: ExpenseReach, ctx: Ctx, hash: string) {
    return {
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: hash,
      correlation: ctx.correlation,
    }
  }
  async list(actor: Actor, page: Page, filters: SettlementFilters) {
    const r = await this.reach(actor, 'get_settlements')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...x }) => x),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(settlementListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_settlements_id')
    const x = await this.store.find(id, actor.principal, r)
    if (!x) throw new SettlementNotFound()
    return x
  }
  async create(actor: Actor, id: string, v: NewSettlement, ctx: Ctx) {
    const r = await this.reach(actor, 'post_settlements')
    const hash = sha('post_settlements', actor.principal, JSON.stringify(v))
    return receiptOf(
      await this.store.create({ ...this.common(actor, r, ctx, hash), id, value: v }),
      CREATE_SETTLEMENT_REFUSALS,
    )
  }
  async approve(actor: Actor, id: string, version: number, ctx: Ctx) {
    const r = await this.reach(actor, 'post_settlements_id_approve')
    const hash = sha('post_settlements_id_approve', actor.principal, id, String(version))
    return receiptOf(
      await this.store.approve({ ...this.common(actor, r, ctx, hash), id, version }),
      APPROVE_SETTLEMENT_REFUSALS,
    )
  }
  async pay(actor: Actor, id: string, version: number, v: SettlementPayment, ctx: Ctx) {
    const r = await this.reach(actor, 'post_settlements_id_pay')
    const hash = sha('post_settlements_id_pay', actor.principal, id, String(version), JSON.stringify(v))
    return receiptOf(
      await this.store.pay({ ...this.common(actor, r, ctx, hash), id, version, value: v }),
      PAY_SETTLEMENT_REFUSALS,
    )
  }
  async reverse(actor: Actor, id: string, version: number, v: SettlementReversal, ctx: Ctx) {
    const r = await this.reach(actor, 'post_settlements_id_reverse')
    const hash = sha(
      'post_settlements_id_reverse',
      actor.principal,
      id,
      String(version),
      JSON.stringify(v),
    )
    return receiptOf(
      await this.store.reverse({ ...this.common(actor, r, ctx, hash), id, version, value: v }),
      REVERSE_SETTLEMENT_REFUSALS,
    )
  }
}
