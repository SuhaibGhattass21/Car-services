import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import {
  interactionListing,
  type Interaction,
  type InteractionFilters,
  type NewInteraction,
} from '../domain/interaction'

/** Which interactions a staff member reaches: all, those of their department, or their own and related ones. */
export type InteractionReach = { all: boolean; department: boolean; assigned: boolean }
export type InteractionRefusal =
  | 'conflict'
  | 'not_found'
  | 'stale'
  | 'no_staff'
  | 'invalid_reference'
  | 'mismatch'
  | 'out_of_reach'
  | 'future'
  | 'no_follow_up'
  | 'completed'
export type InteractionOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: InteractionRefusal }
export interface Interactions {
  list(
    p: Page & { limit: number },
    f: InteractionFilters,
    self: string,
    r: InteractionReach,
  ): Promise<(Interaction & { mark: string })[]>
  find(id: string, self: string, r: InteractionReach): Promise<Interaction | null>
  create(i: {
    value: NewInteraction
    id: string
    key: string
    requestHash: string
    actor: string
    reach: InteractionReach
    correlation: string
  }): Promise<InteractionOutcome>
  complete(i: {
    id: string
    outcome: string
    version: number
    key: string
    requestHash: string
    actor: string
    reach: InteractionReach
    correlation: string
  }): Promise<InteractionOutcome>
}
const REFUSALS: Record<InteractionRefusal, [403 | 404 | 409 | 412 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Interaction not found'],
  stale: [412, 'STALE_VERSION', 'The interaction changed since you read it'],
  no_staff: [403, 'ROLE_DENIED', 'You are not allowed to do this'],
  invalid_reference: [422, 'INVALID_REFERENCE', 'The customer, request or job does not exist'],
  mismatch: [422, 'MISMATCHED_LINKS', 'The customer, request and job do not belong together'],
  out_of_reach: [422, 'INVALID_REFERENCE', 'The customer, request or job does not exist'],
  future: [422, 'INVALID_OCCURRED', 'The interaction cannot be in the future'],
  no_follow_up: [422, 'NO_FOLLOW_UP', 'This interaction has no follow-up to close'],
  completed: [409, 'ALREADY_COMPLETED', 'The follow-up is already closed'],
}
const hash = (parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
/** The CRM log of calls, app chats and WhatsApp summaries, with follow-ups for Customer Service. */
export class InteractionService {
  constructor(
    private readonly store: Interactions,
    private readonly auth: Authorizer,
  ) {}
  private async staff(actor: Actor, operation: string): Promise<InteractionReach> {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    return r
  }
  private done(out: InteractionOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
  async list(actor: Actor, page: Page, filters: InteractionFilters) {
    const r = await this.staff(actor, 'get_interactions')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...i }) => i),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(interactionListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.staff(actor, 'get_interactions_id')
    const i = await this.store.find(id, actor.principal, r)
    if (!i) throw new Denied(404, 'NOT_FOUND', 'Interaction not found')
    return i
  }
  async create(actor: Actor, v: NewInteraction, ctx: { key: string; id: string; correlation: string }) {
    const reach = await this.staff(actor, 'post_interactions')
    return this.done(
      await this.store.create({
        value: v,
        id: ctx.id,
        key: ctx.key,
        requestHash: hash(['post_interactions', actor.principal, JSON.stringify(v)]),
        actor: actor.principal,
        reach,
        correlation: ctx.correlation,
      }),
    )
  }
  async complete(
    actor: Actor,
    id: string,
    outcome: string,
    version: number,
    ctx: { key: string; correlation: string },
  ) {
    const reach = await this.staff(actor, 'post_interactions_id_complete')
    return this.done(
      await this.store.complete({
        id,
        outcome,
        version,
        key: ctx.key,
        requestHash: hash([
          'post_interactions_id_complete',
          actor.principal,
          id,
          String(version),
          outcome,
        ]),
        actor: actor.principal,
        reach,
        correlation: ctx.correlation,
      }),
    )
  }
}
