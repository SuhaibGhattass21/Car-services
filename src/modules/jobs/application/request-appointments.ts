import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { MAX_AHEAD_DAYS, type NewAppointment } from '../domain/appointment'
import type { RequestReach } from './requests'

export type RequestAppointmentRefusal =
  'conflict' | 'not_found' | 'stale' | 'request_closed' | 'exists' | 'past' | 'too_far'
export type RequestAppointmentOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: RequestAppointmentRefusal }
export interface AppointmentRecorder {
  record(i: {
    request: string
    version: number
    value: NewAppointment
    principal: string
    byCustomer: boolean
    reach: RequestReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<RequestAppointmentOutcome>
}
const REFUSALS: Record<RequestAppointmentRefusal, [404 | 409 | 412 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Request not found'],
  stale: [412, 'STALE_VERSION', 'The request changed since you read it'],
  request_closed: [409, 'REQUEST_CLOSED', 'The request is no longer open'],
  exists: [409, 'APPOINTMENT_EXISTS', 'This request already has an appointment. Reschedule it instead'],
  past: [422, 'INVALID_TIME', 'The time must be in the future'],
  too_far: [422, 'INVALID_TIME', 'The time is too far ahead'],
}
/** The preferred visit time is recorded before Operations confirms it. The owner or Customer Service may do it. */
export class RequestAppointmentRecorder {
  constructor(
    private readonly store: AppointmentRecorder,
    private readonly auth: Authorizer,
    private readonly now: () => number = Date.now,
  ) {}
  async record(
    actor: Actor,
    request: string,
    version: number,
    v: NewAppointment,
    ctx: { key: string; correlation: string },
  ) {
    const byCustomer = actor.kind === 'customer'
    const scopes: Scope[] = byCustomer
      ? []
      : await this.auth.scopes(actor.principal, 'post_requests_id_appointments')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!byCustomer && !reach.all && !reach.department && !reach.assigned)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    const at = new Date(v.requested).getTime(),
      now = this.now()
    if (at <= now) throw new Denied(...(REFUSALS.past as [422, string, string]))
    if (at > now + MAX_AHEAD_DAYS * 86400_000)
      throw new Denied(...(REFUSALS.too_far as [422, string, string]))
    const out = await this.store.record({
      request,
      version,
      value: v,
      principal: actor.principal,
      byCustomer,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(
          [
            'post_requests_id_appointments',
            actor.principal,
            request,
            String(version),
            JSON.stringify(v),
          ].join('\n'),
        )
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
