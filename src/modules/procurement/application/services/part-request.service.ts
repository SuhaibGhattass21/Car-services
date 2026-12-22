import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  CREATE_PART_REFUSALS,
  PART_ACTION_REFUSALS,
  PartRequestNotFound,
  refusalOf,
} from '../../domain/errors/procurement.errors'
import {
  partListing,
  type NewPartRequest,
  type PartAction,
  type PartFilters,
} from '../../domain/rules/part-request.rules'
import type { PartRequestPort } from '../ports/part-request.port'
import type { Reach } from '../ports/purchase.port'

const hash = (...parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
const text = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x))

/** Technical staff ask for parts for a work order. Procurement says whether they can be had. */
export class PartRequestService {
  constructor(
    private readonly store: PartRequestPort,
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
  async list(actor: Actor, page: Page, filters: PartFilters) {
    const r = await this.reach(actor, 'get_part_requests')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...x }) => x),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(partListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_part_requests_id')
    const out = await this.store.find(id, actor.principal, r)
    if (!out) throw new PartRequestNotFound()
    return out
  }
  async create(actor: Actor, v: NewPartRequest, ctx: { key: string; correlation: string }) {
    const reach = await this.reach(actor, 'post_part_requests')
    const out = await this.store.create({
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: hash('post_part_requests', actor.principal, text(v)),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay')
      return (out as unknown as { receipt: { version: number } }).receipt
    throw refusalOf(CREATE_PART_REFUSALS, out.outcome)
  }
  async act(
    actor: Actor,
    id: string,
    version: number,
    action: PartAction,
    ctx: { key: string; correlation: string },
  ) {
    const reach = await this.reach(actor, `post_part_requests_id_${action.type}`)
    const out = await this.store.act({
      id,
      version,
      action,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: hash(action.type, actor.principal, id, String(version), text(action)),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay')
      return (out as unknown as { receipt: { version: number } }).receipt
    throw refusalOf(PART_ACTION_REFUSALS, out.outcome)
  }
}
