import { APPOINTMENT_STATES } from '../enums/appointment-state.enum'
import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'

/** Proposed values. Not approved policy. */
export const VISIT_MINUTES = 60
export const RESCHEDULE_CUTOFF_MINUTES = 120
export const MAX_AHEAD_DAYS = 180
export const MAX_REASON = 500
export type Appointment = {
  id: string
  version: number
  created_at: string
  updated_at: string
  request: string
  method: 'pickup' | 'dropoff' | 'onsite'
  requested: string
  confirmed?: string
  location: string
  assigned?: string
  capacity: 'pending' | 'available' | 'unavailable'
  reason?: string
  state: string
}
export type AppointmentFilters = { request?: string; assigned?: string; state?: string }
export type Confirmation = { confirmed: string; assigned?: string }
export type Reschedule = { requested: string; reason: string }

const strict = (body: unknown, keys: string[]) => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !keys.includes(k))) throw new InvalidInput()
  return b
}
const uuid = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
const instant = (v: unknown) => {
  if (typeof v !== 'string' || !isInstant(v)) throw new InvalidInput()
  return new Date(v).toISOString()
}
export function confirmationOf(body: unknown): Confirmation {
  const b = strict(body, ['confirmed', 'assigned'])
  const c: Confirmation = { confirmed: instant(b.confirmed) }
  if (b.assigned !== undefined) c.assigned = uuid(b.assigned)
  return c
}
export function rescheduleOf(body: unknown): Reschedule {
  const b = strict(body, ['requested', 'reason'])
  if (typeof b.reason !== 'string' || b.reason.trim().length < 1 || b.reason.length > MAX_REASON)
    throw new InvalidInput()
  return { requested: instant(b.requested), reason: b.reason.trim() }
}
export function appointmentFiltersOf(q: Record<string, unknown>): AppointmentFilters {
  const f: AppointmentFilters = {}
  if (q.request !== undefined) f.request = uuid(q.request)
  if (q.assigned !== undefined) f.assigned = uuid(q.assigned)
  if (q.state !== undefined) {
    if (typeof q.state !== 'string' || !(APPOINTMENT_STATES as readonly string[]).includes(q.state))
      throw new InvalidInput()
    f.state = q.state
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const appointmentListing = (f: AppointmentFilters) =>
  'appointments:' + JSON.stringify([f.request, f.assigned, f.state])
export type NewAppointment = {
  method: 'pickup' | 'dropoff' | 'onsite'
  requested: string
  location: string
}
export function newAppointmentOf(body: unknown): NewAppointment {
  const b = strict(body, ['method', 'requested', 'location'])
  if (b.method !== 'pickup' && b.method !== 'dropoff' && b.method !== 'onsite') throw new InvalidInput()
  if (typeof b.location !== 'string' || b.location.trim().length < 1 || b.location.length > 500)
    throw new InvalidInput()
  return { method: b.method, requested: instant(b.requested), location: b.location.trim() }
}
