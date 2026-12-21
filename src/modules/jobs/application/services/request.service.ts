import { RequestNotFound, requestRefusal } from '../../domain/errors/jobs.errors'
import { createHash, randomUUID } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { DomainError, RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  preferredOk,
  requestListing,
  type NewRequest,
  type RequestFilters,
} from '../../domain/rules/request.rules'
import { RequestPort } from '../ports/request.port'
/** Intake of new requests, and the staff view of them. */
export class RequestService {
  constructor(
    private readonly store: RequestPort,
    private readonly auth: Authorizer,
    private readonly now: () => number = Date.now,
  ) {}
  async read(actor: Actor, id: string) {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, 'get_requests_id')
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    const found = await this.store.find(id, actor.principal, r)
    if (!found) throw new RequestNotFound()
    return found
  }
  async list(actor: Actor, page: Page, filters: RequestFilters) {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, 'get_requests')
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...i }) => i),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(requestListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  /** A customer for themselves, a representative with an authorization, or call center staff for a customer. */
  async create(actor: Actor, v: NewRequest, ctx: { key: string; correlation: string }) {
    if (actor.kind !== 'customer') {
      const scopes = await this.auth.scopes(actor.principal, 'post_requests')
      if (scopes.length === 0) throw new RoleDenied()
    }
    if (v.preferred_at !== undefined && !preferredOk(v.preferred_at, this.now()))
      throw new DomainError(
        'invalid',
        'INVALID_TIME',
        'Choose a time in the future, within the booking window',
      )
    const out = await this.store.create({
      value: v,
      id: randomUUID(),
      actor,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_requests', actor.principal, JSON.stringify(v)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw requestRefusal(out.outcome)
  }
}
