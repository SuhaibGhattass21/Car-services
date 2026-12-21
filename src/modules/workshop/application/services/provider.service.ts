import { createHash } from 'node:crypto'
import type { Authorizer } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  CREATE_PROVIDER_REFUSALS,
  ProviderNotFound,
  refusalOf,
} from '../../domain/errors/workshop.errors'
import {
  providerListing,
  type NewProvider,
  type ProviderFilters,
} from '../../domain/rules/provider.rules'
import type { ProviderPort } from '../ports/provider.port'

/** Procurement keeps the directory of workshops, suppliers and tow operators; Finance reads the commercial side. */
export class ProviderService {
  constructor(
    private readonly store: ProviderPort,
    private readonly auth: Authorizer,
  ) {}
  /** The directory is organization-wide, so any scope on the grant is enough. */
  private async allow(actor: Actor, operation: string) {
    const scopes = actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    if (scopes.length === 0) throw new RoleDenied()
  }
  async list(actor: Actor, page: Page, filters: ProviderFilters) {
    await this.allow(actor, 'get_providers')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...p }) => p),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(providerListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    await this.allow(actor, 'get_providers_id')
    const p = await this.store.find(id)
    if (!p) throw new ProviderNotFound()
    return p
  }
  async commercial(actor: Actor, id: string) {
    await this.allow(actor, 'get_providers_id_commercial')
    const c = await this.store.commercial(id)
    if (!c) throw new ProviderNotFound()
    return c
  }
  async create(actor: Actor, v: NewProvider, ctx: { key: string; correlation: string }) {
    await this.allow(actor, 'post_providers')
    const out = await this.store.create({
      value: v,
      principal: actor.principal,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_providers', actor.principal, JSON.stringify(v)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw refusalOf(CREATE_PROVIDER_REFUSALS, out.outcome)
  }
}
