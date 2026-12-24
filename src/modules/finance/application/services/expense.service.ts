import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  ACT_EXPENSE_REFUSALS,
  CREATE_EXPENSE_REFUSALS,
  ExpenseNotFound,
  refusalOf,
} from '../../domain/errors/finance.errors'
import { expenseListing, type ExpenseFilters, type NewExpense } from '../../domain/rules/expense.rules'
import type { ExpenseAction, ExpenseDone, ExpensePort, ExpenseReach } from '../ports/expense.port'

const sha = (...parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
type Ctx = { key: string; correlation: string }
const receiptOf = (out: ExpenseDone, table: Parameters<typeof refusalOf>[0]) => {
  if (out.outcome === 'done' || out.outcome === 'replay')
    return (out as unknown as { receipt: { version: number } }).receipt
  throw refusalOf(table, out.outcome)
}

/** Finance records incurred costs; a Finance manager recognises or voids them. */
export class ExpenseService {
  constructor(
    private readonly store: ExpensePort,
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
  async list(actor: Actor, page: Page, filters: ExpenseFilters) {
    const r = await this.reach(actor, 'get_expenses')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...x }) => x),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(expenseListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_expenses_id')
    const x = await this.store.find(id, actor.principal, r)
    if (!x) throw new ExpenseNotFound()
    return x
  }
  async create(actor: Actor, id: string, v: NewExpense, ctx: Ctx) {
    const r = await this.reach(actor, 'post_expenses')
    const hash = sha('post_expenses', actor.principal, JSON.stringify(v))
    return receiptOf(
      await this.store.create({ ...this.common(actor, r, ctx, hash), id, value: v }),
      CREATE_EXPENSE_REFUSALS,
    )
  }
  async act(
    actor: Actor,
    id: string,
    version: number,
    action: ExpenseAction,
    reason: string | undefined,
    ctx: Ctx,
  ) {
    const op = `post_expenses_id_${action}`
    const r = await this.reach(actor, op)
    const hash = sha(op, actor.principal, id, String(version), reason ?? '')
    return receiptOf(
      await this.store.act({ ...this.common(actor, r, ctx, hash), id, version, action, reason }),
      ACT_EXPENSE_REFUSALS,
    )
  }
}
