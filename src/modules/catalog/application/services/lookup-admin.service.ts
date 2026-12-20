import { LookupNotFound } from '../../domain/errors/catalog.errors'
import { lookupRefusal } from '../../domain/errors/catalog.errors'
import { createHash } from 'node:crypto'
import { requireScope, type Authorizer } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { lookupListing, type LookupFilters, type NewLookup } from '../../domain/rules/lookup-admin.rules'
import { LookupPort } from '../ports/lookup.port'
/** Reference options with an optional parent. Super Admin only. */
export class LookupAdminService {
  constructor(
    private readonly store: LookupPort,
    private readonly auth: Authorizer,
  ) {}
  async list(actor: Actor, page: Page, filters: LookupFilters) {
    await requireScope(this.auth, actor, 'get_lookups', 'organization')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...b }) => b),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(lookupListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    await requireScope(this.auth, actor, 'get_lookups_id', 'organization')
    const b = await this.store.find(id)
    if (!b) throw new LookupNotFound()
    return b
  }
  async create(actor: Actor, v: NewLookup, ctx: { key: string; id: string; correlation: string }) {
    await requireScope(this.auth, actor, 'post_lookups', 'organization')
    const out = await this.store.create({
      value: v,
      id: ctx.id,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(
          [
            'post_lookups',
            v.family,
            v.code,
            v.parent ?? '',
            v.label_en,
            v.label_ar,
            String(v.active),
          ].join('\n'),
        )
        .digest('hex'),
      receipt: {
        id: ctx.id,
        version: 1,
        state: v.active ? 'active' : 'inactive',
        correlation: ctx.correlation,
      },
      actor: actor.principal,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw lookupRefusal(out.outcome)
  }
}
