import { createHash } from 'node:crypto'
import type { Authorizer } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  CREATE_RESOURCE_REFUSALS,
  ResourceNotFound,
  refusalOf,
} from '../../domain/errors/workshop.errors'
import {
  resourceListing,
  type NewResource,
  type ResourceFilters,
} from '../../domain/rules/resource.rules'
import type { ResourcePort } from '../ports/resource.port'

/** The workshop keeps its bays, technicians and tools. Any scope on the grant is enough. */
export class ResourceService {
  constructor(
    private readonly store: ResourcePort,
    private readonly auth: Authorizer,
  ) {}
  private async allow(actor: Actor, operation: string) {
    const scopes = actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    if (scopes.length === 0) throw new RoleDenied()
  }
  async list(actor: Actor, page: Page, filters: ResourceFilters) {
    await this.allow(actor, 'get_resources')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...x }) => x),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(resourceListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    await this.allow(actor, 'get_resources_id')
    const x = await this.store.find(id)
    if (!x) throw new ResourceNotFound()
    return x
  }
  async create(actor: Actor, v: NewResource, ctx: { key: string; correlation: string }) {
    await this.allow(actor, 'post_resources')
    const out = await this.store.create({
      value: v,
      principal: actor.principal,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_resources', actor.principal, JSON.stringify(v)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw refusalOf(CREATE_RESOURCE_REFUSALS, out.outcome)
  }
}
