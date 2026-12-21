import { RECORD_REQUEST_APPOINTMENT_REFUSALS } from '../../domain/errors/jobs.errors'
import { recordRequestAppointmentRefusal } from '../../domain/errors/jobs.errors'
import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { DomainError, RoleDenied } from '../../../../shared/errors'
import { MAX_AHEAD_DAYS, type NewAppointment } from '../../domain/rules/appointment.rules'
import { RequestAppointmentRecorderPort } from '../ports/record-request-appointment.port'
/** The preferred visit time is recorded before Operations confirms it. The owner or Customer Service may do it. */
export class RequestAppointmentRecorder {
  constructor(
    private readonly store: RequestAppointmentRecorderPort,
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
    if (!byCustomer && !reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
    const at = new Date(v.requested).getTime(),
      now = this.now()
    if (at <= now) throw new DomainError(...RECORD_REQUEST_APPOINTMENT_REFUSALS.past)
    if (at > now + MAX_AHEAD_DAYS * 86400_000)
      throw new DomainError(...RECORD_REQUEST_APPOINTMENT_REFUSALS.too_far)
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
    throw recordRequestAppointmentRefusal(out.outcome)
  }
}
