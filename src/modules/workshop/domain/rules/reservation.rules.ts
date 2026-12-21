import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'
import { RESERVATION_STATES, type ReservationState } from '../enums/reservation-state.enum'

export type Reservation = {
  id: string
  version: number
  created_at: string
  updated_at: string
  work: string
  resource: string
  starts: string
  ends: string
  priority: number
  state: ReservationState
}
export const RESERVATION_FILTERS = ['work', 'resource', 'state']
export type ReservationFilters = Partial<Record<'work' | 'resource' | 'state', string>>
export function reservationFiltersOf(q: Record<string, unknown>): ReservationFilters {
  const f: ReservationFilters = {}
  for (const k of ['work', 'resource'] as const) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  if (q.state !== undefined) {
    if (!(RESERVATION_STATES as readonly string[]).includes(q.state as string)) throw new InvalidInput()
    f.state = q.state as string
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const reservationListing = (f: ReservationFilters) =>
  'reservations:' + JSON.stringify([f.work, f.resource, f.state])

export type NewReservation = {
  work: string
  resource: string
  starts: string
  ends: string
  priority: number
}
export const MAX_PRIORITY = 1000
const asObject = (body: unknown, allowed: string[]) => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !allowed.includes(k))) throw new InvalidInput()
  return b
}
const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
const instant = (v: unknown) => {
  if (typeof v !== 'string' || !isInstant(v)) throw new InvalidInput()
  return new Date(v).toISOString()
}
export function newReservationOf(body: unknown): NewReservation {
  const b = asObject(body, ['work', 'resource', 'starts', 'ends', 'priority'])
  if (
    !Number.isInteger(b.priority) ||
    (b.priority as number) < 0 ||
    (b.priority as number) > MAX_PRIORITY
  )
    throw new InvalidInput()
  const v = {
    work: id(b.work),
    resource: id(b.resource),
    starts: instant(b.starts),
    ends: instant(b.ends),
    priority: b.priority as number,
  }
  if (Date.parse(v.ends) <= Date.parse(v.starts)) throw new InvalidInput()
  return v
}
/** Cancelling and releasing both end a booking and both need a reason. */
export function reservationReasonOf(body: unknown): { reason: string } {
  const b = asObject(body, ['reason'])
  if (typeof b.reason !== 'string' || b.reason.trim().length < 1 || b.reason.trim().length > 1000)
    throw new InvalidInput()
  return { reason: b.reason.trim() }
}
