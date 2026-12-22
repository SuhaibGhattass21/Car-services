import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { PURCHASE_REFUSALS, refusalOf } from '../../domain/errors/procurement.errors'
import {
  hashText,
  purchaseListing,
  type NewPurchase,
  type PurchaseAction,
  type PurchaseFilter,
} from '../../domain/rules/purchase.rules'
import type { PurchasePort, Reach } from '../ports/purchase.port'

const OPERATION: Record<PurchaseAction['type'], string> = {
  authorize: 'post_purchases_id_authorize',
  order: 'post_purchases_id_order',
  cancel: 'post_purchases_id_cancel',
  close: 'post_purchases_id_close',
  revise: 'post_purchases_id_revise',
}
const hash = (...parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')

/** Procurement buys for jobs and for the company. The Procurement Manager authorizes. */
export class PurchaseService {
  constructor(
    private readonly store: PurchasePort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<Reach> {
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
  async list(actor: Actor, f: PurchaseFilter, page: Page) {
    const r = await this.reach(actor, 'get_purchases')
    const rows = await this.store.list(f, { ...page, limit: page.limit + 1 }, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...x }) => x),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(purchaseListing(f), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const out = await this.store.read(id, actor.principal, await this.reach(actor, 'get_purchases_id'))
    if (!out) throw refusalOf(PURCHASE_REFUSALS, 'not_found')
    return out
  }
  async managerView(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_purchases_id_manager_view')
    const out = await this.store.managerView(id, actor.principal, r)
    if (!out) throw refusalOf(PURCHASE_REFUSALS, 'not_found')
    return out
  }
  async create(actor: Actor, v: NewPurchase, ctx: { key: string; correlation: string }) {
    const reach = await this.reach(actor, 'post_purchases')
    const out = await this.store.create({
      value: v,
      reach,
      principal: actor.principal,
      key: ctx.key,
      requestHash: hash('purchases', actor.principal, hashText(v)),
      correlation: ctx.correlation,
    })
    return this.result(out)
  }
  async act(
    actor: Actor,
    id: string,
    version: number,
    action: PurchaseAction,
    ctx: { key: string; correlation: string },
  ) {
    const reach = await this.reach(actor, OPERATION[action.type])
    const out = await this.store.act({
      id,
      version,
      action,
      reach,
      principal: actor.principal,
      key: ctx.key,
      requestHash: hash(action.type, actor.principal, id, String(version), hashText(action)),
      correlation: ctx.correlation,
    })
    return this.result(out)
  }
  private result(out: { outcome: string }) {
    if (out.outcome === 'done' || out.outcome === 'replay')
      return (out as unknown as { receipt: { version: number } }).receipt
    throw refusalOf(PURCHASE_REFUSALS, out.outcome)
  }
}
