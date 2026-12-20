import { BundleItemNotFound } from '../../domain/errors/catalog.errors'
import { bundleItemRefusal } from '../../domain/errors/catalog.errors'
import { createHash } from 'node:crypto'
import { requireScope, type Authorizer } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  bundleItemListing,
  type BundleItemFilters,
  type NewBundleItem,
} from '../../domain/rules/bundle-item.rules'
import { BundleItemPort } from '../ports/bundle-item.port'
/** Groups services into bundles for catalog organization. Super Admin only. */
export class BundleItemService {
  constructor(
    private readonly store: BundleItemPort,
    private readonly auth: Authorizer,
  ) {}
  async list(actor: Actor, page: Page, filters: BundleItemFilters) {
    await requireScope(this.auth, actor, 'get_bundle_items', 'organization')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...b }) => b),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(bundleItemListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    await requireScope(this.auth, actor, 'get_bundle_items_id', 'organization')
    const b = await this.store.find(id)
    if (!b) throw new BundleItemNotFound()
    return b
  }
  async create(actor: Actor, v: NewBundleItem, ctx: { key: string; id: string; correlation: string }) {
    await requireScope(this.auth, actor, 'post_bundle_items', 'organization')
    const out = await this.store.create({
      value: v,
      id: ctx.id,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_bundle_items', v.bundle, v.service].join('\n'))
        .digest('hex'),
      receipt: { id: ctx.id, version: 1, state: 'active', correlation: ctx.correlation },
      actor: actor.principal,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw bundleItemRefusal(out.outcome)
  }
}
