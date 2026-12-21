import { createHash } from 'node:crypto'
import type { Authorizer } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  CREATE_COMPATIBILITY_REFUSALS,
  CompatibilityNotFound,
  refusalOf,
} from '../../domain/errors/workshop.errors'
import {
  compatibilityListing,
  type CompatibilityFilters,
  type NewCompatibility,
} from '../../domain/rules/compatibility.rules'
import type { CompatibilityPort } from '../ports/compatibility.port'

/** Procurement keeps the index of which supplier serves which vehicle make, model and part category. */
export class CompatibilityService {
  constructor(
    private readonly store: CompatibilityPort,
    private readonly auth: Authorizer,
  ) {}
  /** The index is organization-wide, so any scope on the grant is enough. */
  private async allow(actor: Actor, operation: string) {
    const scopes = actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    if (scopes.length === 0) throw new RoleDenied()
  }
  async list(actor: Actor, page: Page, filters: CompatibilityFilters) {
    await this.allow(actor, 'get_compatibilities')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...c }) => c),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(compatibilityListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    await this.allow(actor, 'get_compatibilities_id')
    const c = await this.store.find(id)
    if (!c) throw new CompatibilityNotFound()
    return c
  }
  async create(actor: Actor, v: NewCompatibility, ctx: { key: string; correlation: string }) {
    await this.allow(actor, 'post_compatibilities')
    const out = await this.store.create({
      value: v,
      principal: actor.principal,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_compatibilities', actor.principal, JSON.stringify(v)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw refusalOf(CREATE_COMPATIBILITY_REFUSALS, out.outcome)
  }
}
