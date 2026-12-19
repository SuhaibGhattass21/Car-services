import { createHash } from 'node:crypto'
import { requireScope, type Authorizer } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import {
  lookupListing,
  type LookupRecord,
  type LookupFilters,
  type NewLookup,
} from '../domain/lookup-admin'

export type LookupOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome: 'conflict' | 'unknown_parent' | 'wrong_parent' | 'duplicate'
    }
export interface LookupStore {
  list(p: Page & { limit: number }, f: LookupFilters): Promise<(LookupRecord & { mark: string })[]>
  find(id: string): Promise<LookupRecord | null>
  create(i: {
    value: NewLookup
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<LookupOutcome>
}
const REFUSALS: Record<string, [409 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  unknown_parent: [422, 'UNKNOWN_PARENT', 'The parent does not exist'],
  wrong_parent: [422, 'INVALID_PARENT', 'The parent is not of a suitable family'],
  duplicate: [409, 'DUPLICATE_LOOKUP', 'That code already exists in the family'],
}
/** Reference options with an optional parent. Super Admin only. */
export class LookupAdminService {
  constructor(
    private readonly store: LookupStore,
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
    if (!b) throw new Denied(404, 'NOT_FOUND', 'LookupRecord not found')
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
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
