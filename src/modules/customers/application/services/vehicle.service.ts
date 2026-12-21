import { VehicleNotFound } from '../../domain/errors/customers.errors'
import { vehicleRefusal } from '../../domain/errors/customers.errors'
import { createHash } from 'node:crypto'
import { requireScope, type Authorizer, type Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { DomainError, RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  historyListing,
  vehicleListing,
  type NewVehicle,
  type Transfer,
  type VehicleFilters,
  type VehiclePatch,
} from '../../domain/rules/vehicle.rules'
import { VehicleReach, VehicleOutcome, VehiclePort } from '../ports/vehicle.port'
const hash = (parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
/** VehiclePort, one per normalized plate, with ownership that moves only by a verified transfer. */
export class VehicleService {
  constructor(
    private readonly store: VehiclePort,
    private readonly auth: Authorizer,
  ) {}
  private async staff(actor: Actor, operation: string): Promise<VehicleReach> {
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
  private done(out: VehicleOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw vehicleRefusal(out.outcome)
  }
  async list(actor: Actor, page: Page, filters: VehicleFilters) {
    const r = await this.staff(actor, 'get_vehicles')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...v }) => v),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(vehicleListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.staff(actor, 'get_vehicles_id')
    const v = await this.store.find(id, actor.principal, r)
    if (!v) throw new VehicleNotFound()
    return v
  }
  async register(actor: Actor, v: NewVehicle, ctx: { key: string; id: string; correlation: string }) {
    const byCustomer = actor.kind === 'customer'
    if (!byCustomer) await this.staff(actor, 'post_vehicles')
    // A customer registers for themselves. Staff say whose it is.
    if (byCustomer && v.customer_id !== undefined) throw new RoleDenied()
    if (!byCustomer && v.customer_id === undefined) this.done({ outcome: 'customer_required' })
    if (!v.declaration)
      throw new DomainError('invalid', 'DECLARATION_REQUIRED', 'Ownership must be declared')
    return this.done(
      await this.store.register({
        value: v,
        id: ctx.id,
        key: ctx.key,
        requestHash: hash(['post_vehicles', actor.principal, JSON.stringify(v)]),
        actor: actor.principal,
        byCustomer,
        correlation: ctx.correlation,
      }),
    )
  }
  async patch(
    actor: Actor,
    id: string,
    p: VehiclePatch,
    version: number,
    ctx: { key: string; correlation: string },
  ) {
    const byCustomer = actor.kind === 'customer'
    const reach = byCustomer
      ? { all: false, department: false, assigned: false }
      : await this.staff(actor, 'patch_vehicles_id')
    return this.done(
      await this.store.patch({
        id,
        value: p,
        version,
        key: ctx.key,
        requestHash: hash([
          'patch_vehicles_id',
          actor.principal,
          id,
          String(version),
          JSON.stringify(p),
        ]),
        actor: actor.principal,
        byCustomer,
        reach,
        correlation: ctx.correlation,
      }),
    )
  }
  async history(actor: Actor, id: string, page: Page) {
    // Owners and, later, one-job representatives. Staff read job history through the jobs themselves.
    if (actor.kind !== 'customer') throw new RoleDenied()
    const rows = await this.store.history(id, { ...page, limit: page.limit + 1 }, actor.principal)
    if (!rows) throw new VehicleNotFound()
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...j }) => j),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(historyListing(id), page, last.mark, last.id)
          : undefined,
    }
  }
  async technical(actor: Actor, id: string) {
    await this.staff(actor, 'get_vehicles_id_technical')
    // Assigned technical staff only: the record is reached through a task the caller holds.
    const t = await this.store.technical(id, actor.principal)
    if (!t) throw new VehicleNotFound()
    return t
  }
  async transfer(
    actor: Actor,
    id: string,
    t: Transfer,
    version: number,
    ctx: { key: string; correlation: string },
  ) {
    await requireScope(this.auth, actor, 'post_vehicles_id_transfer', 'organization')
    return this.done(
      await this.store.transfer({
        id,
        value: t,
        version,
        key: ctx.key,
        requestHash: hash([
          'post_vehicles_id_transfer',
          actor.principal,
          id,
          String(version),
          JSON.stringify(t),
        ]),
        actor: actor.principal,
        correlation: ctx.correlation,
      }),
    )
  }
}
