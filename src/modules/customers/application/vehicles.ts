import { createHash } from 'node:crypto'
import { requireScope, type Authorizer, type Scope } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import {
  historyListing,
  vehicleListing,
  type NewVehicle,
  type Transfer,
  type Vehicle,
  type VehicleFilters,
  type VehiclePatch,
} from '../domain/vehicle'

export type VehicleReceipt = Receipt & { related?: string[] }
/** Which vehicles a staff member reaches: all, or those on tasks their department or they hold. */
export type VehicleReach = { all: boolean; department: boolean; assigned: boolean }
export type VehicleRefusal =
  | 'conflict'
  | 'not_found'
  | 'stale'
  | 'review'
  | 'invalid_reference'
  | 'unknown_customer'
  | 'customer_required'
  | 'restricted'
  | 'mileage_decrease'
  | 'no_change'
  | 'no_owner'
  | 'same_owner'
  | 'bad_date'
  | 'bad_consent'
  | 'bad_jobs'
  | 'no_staff'
export type VehicleOutcome =
  { outcome: 'done' | 'replay'; receipt: VehicleReceipt } | { outcome: VehicleRefusal }
export type HistoryItem = { id: string; ref: string; state: string; closed_at?: string }
export type Technical = { id: string; notes?: string; mileage?: number; vin?: string }
export interface Vehicles {
  list(
    p: Page & { limit: number },
    f: VehicleFilters,
    self: string,
    r: VehicleReach,
  ): Promise<(Vehicle & { mark: string })[]>
  find(id: string, self: string, r: VehicleReach): Promise<Vehicle | null>
  register(i: {
    value: NewVehicle
    id: string
    key: string
    requestHash: string
    actor: string
    byCustomer: boolean
    correlation: string
  }): Promise<VehicleOutcome>
  patch(i: {
    id: string
    value: VehiclePatch
    version: number
    key: string
    requestHash: string
    actor: string
    byCustomer: boolean
    reach: VehicleReach
    correlation: string
  }): Promise<VehicleOutcome>
  history(
    id: string,
    p: Page & { limit: number },
    self: string,
  ): Promise<(HistoryItem & { mark: string })[] | null>
  technical(id: string, self: string): Promise<Technical | null>
  transfer(i: {
    id: string
    value: Transfer
    version: number
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<VehicleOutcome>
}
const REFUSALS: Record<VehicleRefusal, [403 | 404 | 409 | 412 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Vehicle not found'],
  stale: [412, 'STALE_VERSION', 'The vehicle changed since you read it'],
  // Deliberately says nothing about who the current owner is.
  review: [
    409,
    'OWNERSHIP_REVIEW',
    'This plate needs an ownership review. Customer Service will contact you',
  ],
  invalid_reference: [422, 'INVALID_REFERENCE', 'Check the make, model and colour'],
  unknown_customer: [422, 'UNKNOWN_CUSTOMER', 'The customer does not exist'],
  customer_required: [422, 'CUSTOMER_REQUIRED', 'Say which customer owns the vehicle'],
  restricted: [403, 'FIELD_RESTRICTED', 'Only staff can change this field'],
  mileage_decrease: [422, 'MILEAGE_DECREASE', 'The mileage cannot go down'],
  no_change: [422, 'NO_CHANGE', 'Nothing would change'],
  no_owner: [422, 'NO_CURRENT_OWNER', 'The vehicle has no current owner to transfer from'],
  same_owner: [422, 'SAME_OWNER', 'The new owner already owns the vehicle'],
  bad_date: [422, 'INVALID_EFFECTIVE_DATE', 'The transfer date is not allowed'],
  bad_consent: [422, 'INVALID_CONSENT', 'The consent must be a clean uploaded file'],
  bad_jobs: [
    422,
    'INVALID_SHARED_JOBS',
    "Shared jobs must be the previous owner's jobs on this vehicle",
  ],
  no_staff: [403, 'ROLE_DENIED', 'You are not allowed to do this'],
}
const hash = (parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
/** Vehicles, one per normalized plate, with ownership that moves only by a verified transfer. */
export class VehicleService {
  constructor(
    private readonly store: Vehicles,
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
    if (!r.all && !r.department && !r.assigned)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    return r
  }
  private done(out: VehicleOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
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
    if (!v) throw new Denied(404, 'NOT_FOUND', 'Vehicle not found')
    return v
  }
  async register(actor: Actor, v: NewVehicle, ctx: { key: string; id: string; correlation: string }) {
    const byCustomer = actor.kind === 'customer'
    if (!byCustomer) await this.staff(actor, 'post_vehicles')
    // A customer registers for themselves. Staff say whose it is.
    if (byCustomer && v.customer_id !== undefined)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    if (!byCustomer && v.customer_id === undefined) this.done({ outcome: 'customer_required' })
    if (!v.declaration) throw new Denied(422, 'DECLARATION_REQUIRED', 'Ownership must be declared')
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
    if (actor.kind !== 'customer') throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    const rows = await this.store.history(id, { ...page, limit: page.limit + 1 }, actor.principal)
    if (!rows) throw new Denied(404, 'NOT_FOUND', 'Vehicle not found')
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
    if (!t) throw new Denied(404, 'NOT_FOUND', 'Vehicle not found')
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
