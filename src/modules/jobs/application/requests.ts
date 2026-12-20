import { createHash, randomUUID } from 'node:crypto'
import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import {
  preferredOk,
  requestListing,
  type NewRequest,
  type RequestFilters,
  type RequestRecord,
} from '../domain/request'

/** Which requests a staff member reaches: all, those they created, those they coordinate, or those on tasks their department or they hold. */
export type RequestReach = { all: boolean; department: boolean; assigned: boolean }
export type RequestRefusal =
  | 'conflict'
  | 'customer_required'
  | 'invalid_customer'
  | 'not_authorized'
  | 'invalid_vehicle'
  | 'invalid_service'
export type RequestOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: RequestRefusal }
export interface Requests {
  list(
    p: Page & { limit: number },
    f: RequestFilters,
    self: string,
    r: RequestReach,
  ): Promise<(RequestRecord & { mark: string })[]>
  create(i: {
    value: NewRequest
    id: string
    actor: Actor
    key: string
    requestHash: string
    correlation: string
  }): Promise<RequestOutcome>
}
const REFUSALS: Record<RequestRefusal, [403 | 409 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  customer_required: [422, 'CUSTOMER_REQUIRED', 'Say which customer this request is for'],
  invalid_customer: [422, 'INVALID_CUSTOMER', 'Choose an active customer'],
  not_authorized: [403, 'NOT_AUTHORIZED', 'You are not authorized to request for this customer'],
  invalid_vehicle: [422, 'INVALID_VEHICLE', 'Choose a vehicle this customer currently owns'],
  invalid_service: [422, 'INVALID_SERVICES', 'Choose services that are offered for this priority'],
}
/** Intake of new requests, and the staff view of them. */
export class RequestService {
  constructor(
    private readonly store: Requests,
    private readonly auth: Authorizer,
    private readonly now: () => number = Date.now,
  ) {}
  async list(actor: Actor, page: Page, filters: RequestFilters) {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, 'get_requests')
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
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
      if (scopes.length === 0) throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    }
    if (v.preferred_at !== undefined && !preferredOk(v.preferred_at, this.now()))
      throw new Denied(422, 'INVALID_TIME', 'Choose a time in the future, within the booking window')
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
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
