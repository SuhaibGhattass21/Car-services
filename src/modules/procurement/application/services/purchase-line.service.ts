import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  MOVEMENT_REFUSALS,
  PurchaseLineNotFound,
  refusalOf,
} from '../../domain/errors/procurement.errors'
import {
  purchaseLineListing,
  type NewMovement,
  type PurchaseLineFilters,
} from '../../domain/rules/purchase-line.rules'
import type { PurchaseLinePort } from '../ports/purchase-line.port'
import type { Reach } from '../ports/purchase.port'

/** Procurement reads ordered lines and posts what physically happens to them. */
export class PurchaseLineService {
  constructor(
    private readonly store: PurchaseLinePort,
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
  async list(actor: Actor, page: Page, filters: PurchaseLineFilters) {
    const r = await this.reach(actor, 'get_purchase_lines')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...x }) => x),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(purchaseLineListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const out = await this.store.find(
      id,
      actor.principal,
      await this.reach(actor, 'get_purchase_lines_id'),
    )
    if (!out) throw new PurchaseLineNotFound()
    return out
  }
  async balance(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_purchase_lines_id_balance')
    const out = await this.store.balance(id, actor.principal, r)
    if (!out) throw new PurchaseLineNotFound()
    return out
  }
  async post(actor: Actor, id: string, v: NewMovement, ctx: { key: string; correlation: string }) {
    const reach = await this.reach(actor, 'post_purchase_lines_id_movements')
    const out = await this.store.post({
      id,
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(
          [
            'post_purchase_lines_id_movements',
            actor.principal,
            id,
            JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x)),
          ].join('\n'),
        )
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay')
      return (out as unknown as { receipt: { version: number } }).receipt
    throw refusalOf(MOVEMENT_REFUSALS, out.outcome)
  }
}
