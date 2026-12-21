import {
  FLEET_EVENT_KINDS,
  KINDS_WITH_NEXT_DUE,
  type FleetEventKind,
} from '../enums/fleet-event-kind.enum'
import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'

export type FleetEvent = {
  id: string
  version: number
  created_at: string
  updated_at: string
  unit: string
  kind: FleetEventKind
  occurred: string
  meter?: number
  liters?: number
  next_due?: string
  expense?: string
  notes?: string
}
export type FleetEventFilters = { unit?: string; expense?: string }
export const FLEET_EVENT_FILTERS = ['unit', 'expense']
export function fleetEventFiltersOf(q: Record<string, unknown>): FleetEventFilters {
  const f: FleetEventFilters = {}
  for (const k of ['unit', 'expense'] as const)
    if (q[k] !== undefined) {
      if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
      f[k] = (q[k] as string).toLowerCase()
    }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const fleetEventListing = (f: FleetEventFilters) =>
  'fleet-events:' + JSON.stringify([f.unit, f.expense])

export type NewFleetEvent = {
  unit: string
  kind: FleetEventKind
  occurred: string
  meter?: number
  liters?: number
  next_due?: string
  expense?: string
  notes?: string
}
/** Fuel carries liters; renewals and maintenance may carry a next due date; nothing else carries either. */
export function newFleetEventOf(body: unknown): NewFleetEvent {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  const allowed = ['unit', 'kind', 'occurred', 'meter', 'liters', 'next_due', 'expense', 'notes']
  if (Object.keys(b).some((k) => !allowed.includes(k))) throw new InvalidInput()
  const id = (v: unknown) => {
    if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
    return v.toLowerCase()
  }
  const at = (v: unknown) => {
    if (typeof v !== 'string' || !isInstant(v)) throw new InvalidInput()
    return new Date(v).toISOString()
  }
  if (!(FLEET_EVENT_KINDS as readonly string[]).includes(b.kind as string)) throw new InvalidInput()
  const v: NewFleetEvent = { unit: id(b.unit), kind: b.kind as FleetEventKind, occurred: at(b.occurred) }
  if (b.meter !== undefined) {
    if (!Number.isInteger(b.meter) || (b.meter as number) < 0 || (b.meter as number) > 2147483647)
      throw new InvalidInput()
    v.meter = b.meter as number
  }
  if (b.liters !== undefined) {
    // Decimal quantity with at most four places, so it stores exactly.
    if (typeof b.liters !== 'number' || !(b.liters >= 0) || b.liters >= 1e11) throw new InvalidInput()
    if (Math.abs(Math.round(b.liters * 1e4) / 1e4 - b.liters) > 1e-9) throw new InvalidInput()
    v.liters = b.liters
  }
  if (b.next_due !== undefined) v.next_due = at(b.next_due)
  if (b.expense !== undefined) v.expense = id(b.expense)
  if (b.notes !== undefined) {
    if (typeof b.notes !== 'string' || b.notes.trim().length < 1 || b.notes.length > 2000)
      throw new InvalidInput()
    v.notes = b.notes.trim()
  }
  if (v.kind === 'fuel' ? !(v.liters && v.liters > 0) : v.liters !== undefined) throw new InvalidInput()
  if (v.next_due !== undefined && !KINDS_WITH_NEXT_DUE.includes(v.kind)) throw new InvalidInput()
  if (v.next_due !== undefined && Date.parse(v.next_due) <= Date.parse(v.occurred))
    throw new InvalidInput()
  return v
}
