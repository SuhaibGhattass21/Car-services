import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  CANCEL_RESERVATION_REFUSALS,
  CREATE_RESERVATION_REFUSALS,
  RELEASE_RESERVATION_REFUSALS,
  ReservationNotFound,
  refusalOf,
} from '../../domain/errors/workshop.errors'
import {
  reservationListing,
  type NewReservation,
  type ReservationFilters,
} from '../../domain/rules/reservation.rules'
import type { WorkshopReach } from '../ports/diagnosis-read.port'
import type { ReservationPort } from '../ports/reservation.port'

const sha = (...parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
type Ctx = { key: string; correlation: string }

/** The workshop books its bays, technicians and tools for internal work orders. */
export class ReservationService {
  constructor(
    private readonly store: ReservationPort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<WorkshopReach> {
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
  async list(actor: Actor, page: Page, filters: ReservationFilters) {
    const r = await this.reach(actor, 'get_reservations')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...x }) => x),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(reservationListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_reservations_id')
    const x = await this.store.find(id, actor.principal, r)
    if (!x) throw new ReservationNotFound()
    return x
  }
  async create(actor: Actor, v: NewReservation, ctx: Ctx) {
    const reach = await this.reach(actor, 'post_reservations')
    const out = await this.store.create({
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: sha('post_reservations', actor.principal, JSON.stringify(v)),
      correlation: ctx.correlation,
      value: v,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw refusalOf(CREATE_RESERVATION_REFUSALS, out.outcome)
  }
  private async end(
    how: 'cancel' | 'release',
    actor: Actor,
    id: string,
    version: number,
    reason: string,
    ctx: Ctx,
  ) {
    const op = `post_reservations_id_${how}`
    const reach = await this.reach(actor, op)
    const out = await this.store.end({
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: sha(op, actor.principal, id, String(version), reason),
      correlation: ctx.correlation,
      id,
      version,
      reason,
      how,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw refusalOf(
      how === 'cancel' ? CANCEL_RESERVATION_REFUSALS : RELEASE_RESERVATION_REFUSALS,
      out.outcome,
    )
  }
  cancel(actor: Actor, id: string, version: number, v: { reason: string }, ctx: Ctx) {
    return this.end('cancel', actor, id, version, v.reason, ctx)
  }
  release(actor: Actor, id: string, version: number, v: { reason: string }, ctx: Ctx) {
    return this.end('release', actor, id, version, v.reason, ctx)
  }
}
