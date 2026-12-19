import { createHash } from 'node:crypto'
import { requireScope, type Authorizer } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import {
  bundleItemListing,
  type BundleItem,
  type BundleItemFilters,
  type NewBundleItem,
} from '../domain/bundle-item'

export type BundleItemOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | { outcome: 'conflict' | 'unknown_bundle' | 'unknown_service' | 'duplicate' }
export interface BundleItems {
  list(p: Page & { limit: number }, f: BundleItemFilters): Promise<(BundleItem & { mark: string })[]>
  find(id: string): Promise<BundleItem | null>
  create(i: {
    value: NewBundleItem
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<BundleItemOutcome>
}
const REFUSALS: Record<string, [409 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  unknown_bundle: [422, 'UNKNOWN_BUNDLE', 'The bundle does not exist or is inactive'],
  unknown_service: [422, 'UNKNOWN_SERVICE', 'The service does not exist or is inactive'],
  duplicate: [409, 'DUPLICATE_BUNDLE_ITEM', 'That service is already in the bundle'],
}
/** Groups services into bundles for catalog organization. Super Admin only. */
export class BundleItemService {
  constructor(
    private readonly store: BundleItems,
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
    if (!b) throw new Denied(404, 'NOT_FOUND', 'Bundle item not found')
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
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
