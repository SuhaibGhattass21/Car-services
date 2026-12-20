import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import {
  appointmentListing,
  type Appointment,
  type AppointmentFilters,
  type Confirmation,
  type Reschedule,
} from '../domain/appointment'

/** Which appointments a staff member reaches: all, or those assigned to them or on tasks their department or they hold. */
export type AppointmentReach = { all: boolean; department: boolean; assigned: boolean }
export type AppointmentRefusal =
  | 'conflict'
  | 'not_found'
  | 'stale'
  | 'invalid_state'
  | 'request_closed'
  | 'past'
  | 'too_far'
  | 'no_staff'
  | 'no_capacity'
  | 'not_yet'
  | 'cutoff'
export type AppointmentOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: AppointmentRefusal }
type Who = { principal: string; byCustomer: boolean; reach: AppointmentReach }
export interface Appointments {
  list(
    p: Page & { limit: number },
    f: AppointmentFilters,
    self: string,
    r: AppointmentReach,
  ): Promise<(Appointment & { mark: string })[]>
  find(id: string, self: string, r: AppointmentReach): Promise<Appointment | null>
  confirm(i: {
    id: string
    value: Confirmation
    version: number
    key: string
    requestHash: string
    who: Who
    correlation: string
  }): Promise<AppointmentOutcome>
  complete(i: {
    id: string
    version: number
    key: string
    requestHash: string
    who: Who
    correlation: string
  }): Promise<AppointmentOutcome>
  reschedule(i: {
    id: string
    value: Reschedule
    version: number
    key: string
    requestHash: string
    who: Who
    correlation: string
  }): Promise<AppointmentOutcome>
}
const REFUSALS: Record<AppointmentRefusal, [403 | 404 | 409 | 412 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Appointment not found'],
  stale: [412, 'STALE_VERSION', 'The appointment changed since you read it'],
  invalid_state: [409, 'INVALID_STATE', 'The appointment is not in a state that allows this'],
  request_closed: [409, 'REQUEST_CLOSED', 'The request is no longer open'],
  past: [422, 'INVALID_TIME', 'The time must be in the future'],
  too_far: [422, 'INVALID_TIME', 'The time is too far ahead'],
  no_staff: [422, 'INVALID_ASSIGNEE', 'The assigned person is not active staff'],
  no_capacity: [422, 'NO_CAPACITY', 'The assigned person is off shift, on leave or already booked then'],
  not_yet: [422, 'VISIT_NOT_DUE', 'The visit time has not come yet'],
  cutoff: [409, 'PAST_CUTOFF', 'This can no longer be changed online. Contact Customer Service'],
}
const hash = (parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
/** Preferred and confirmed visits, with Operations deciding capacity. */
export class AppointmentService {
  constructor(
    private readonly store: Appointments,
    private readonly auth: Authorizer,
  ) {}
  private async staff(actor: Actor, operation: string): Promise<AppointmentReach> {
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
  private done(out: AppointmentOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
  async list(actor: Actor, page: Page, filters: AppointmentFilters) {
    const r = await this.staff(actor, 'get_appointments')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...a }) => a),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(appointmentListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.staff(actor, 'get_appointments_id')
    const a = await this.store.find(id, actor.principal, r)
    if (!a) throw new Denied(404, 'NOT_FOUND', 'Appointment not found')
    return a
  }
  async confirm(
    actor: Actor,
    id: string,
    v: Confirmation,
    version: number,
    ctx: { key: string; correlation: string },
  ) {
    const reach = await this.staff(actor, 'post_appointments_id_confirm')
    return this.done(
      await this.store.confirm({
        id,
        value: v,
        version,
        key: ctx.key,
        requestHash: hash([
          'post_appointments_id_confirm',
          actor.principal,
          id,
          String(version),
          JSON.stringify(v),
        ]),
        who: { principal: actor.principal, byCustomer: false, reach },
        correlation: ctx.correlation,
      }),
    )
  }
  async complete(actor: Actor, id: string, version: number, ctx: { key: string; correlation: string }) {
    const reach = await this.staff(actor, 'post_appointments_id_complete')
    return this.done(
      await this.store.complete({
        id,
        version,
        key: ctx.key,
        requestHash: hash(['post_appointments_id_complete', actor.principal, id, String(version)]),
        who: { principal: actor.principal, byCustomer: false, reach },
        correlation: ctx.correlation,
      }),
    )
  }
  /** A customer reschedules their own visit, up to the cut-off. Operations can change it any time they reach it. */
  async reschedule(
    actor: Actor,
    id: string,
    v: Reschedule,
    version: number,
    ctx: { key: string; correlation: string },
  ) {
    const byCustomer = actor.kind === 'customer'
    const reach = byCustomer
      ? { all: false, department: false, assigned: false }
      : await this.staff(actor, 'post_appointments_id_reschedule')
    return this.done(
      await this.store.reschedule({
        id,
        value: v,
        version,
        key: ctx.key,
        requestHash: hash([
          'post_appointments_id_reschedule',
          actor.principal,
          id,
          String(version),
          JSON.stringify(v),
        ]),
        who: { principal: actor.principal, byCustomer, reach },
        correlation: ctx.correlation,
      }),
    )
  }
}
