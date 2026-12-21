import { AppointmentNotFound } from '../../domain/errors/jobs.errors'
import { appointmentRefusal } from '../../domain/errors/jobs.errors'
import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  appointmentListing,
  type AppointmentFilters,
  type Confirmation,
  type Reschedule,
} from '../../domain/rules/appointment.rules'
import { AppointmentReach, AppointmentOutcome, AppointmentPort } from '../ports/appointment.port'
const hash = (parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
/** Preferred and confirmed visits, with Operations deciding capacity. */
export class AppointmentService {
  constructor(
    private readonly store: AppointmentPort,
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
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    return r
  }
  private done(out: AppointmentOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw appointmentRefusal(out.outcome)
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
    if (!a) throw new AppointmentNotFound()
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
