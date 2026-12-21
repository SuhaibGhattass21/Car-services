import type { FleetUnitStatus } from '../enums/fleet-unit-status.enum'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export type FleetUnit = {
  id: string
  version: number
  created_at: string
  updated_at: string
  plate: string
  kind: string
  capacity: string
  team?: string
  driver?: string
  odometer: number
  status: FleetUnitStatus
}
export type FleetUnitFilters = { team?: string; driver?: string }
export const FLEET_UNIT_FILTERS = ['team', 'driver']
export function fleetUnitFiltersOf(q: Record<string, unknown>): FleetUnitFilters {
  const f: FleetUnitFilters = {}
  for (const k of ['team', 'driver'] as const)
    if (q[k] !== undefined) {
      if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
      f[k] = (q[k] as string).toLowerCase()
    }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const fleetUnitListing = (f: FleetUnitFilters) =>
  'fleet-units:' + JSON.stringify([f.team, f.driver])

export type NewFleetUnit = {
  plate: string
  kind: string
  capacity: string
  team?: string
  driver?: string
  odometer: number
}
/** A new unit starts available; its plate is what the fleet knows it by. */
export function newFleetUnitOf(body: unknown): NewFleetUnit {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (
    Object.keys(b).some((k) => !['plate', 'kind', 'capacity', 'team', 'driver', 'odometer'].includes(k))
  )
    throw new InvalidInput()
  const text = (v: unknown, max: number) => {
    if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > max) throw new InvalidInput()
    return v.trim()
  }
  const id = (v: unknown) => {
    if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
    return v.toLowerCase()
  }
  if (!Number.isInteger(b.odometer) || (b.odometer as number) < 0 || (b.odometer as number) > 2147483647)
    throw new InvalidInput()
  const v: NewFleetUnit = {
    plate: text(b.plate, 20),
    kind: text(b.kind, 100),
    capacity: text(b.capacity, 100),
    odometer: b.odometer as number,
  }
  if (b.team !== undefined) v.team = id(b.team)
  if (b.driver !== undefined) v.driver = id(b.driver)
  return v
}
