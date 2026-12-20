import { InvalidInput } from '../../../shared/errors'
import { isInstant, isUuid } from '../../../shared/paging'

export const SHIFT_STATES = ['planned', 'active', 'completed', 'cancelled'] as const
export type ShiftState = (typeof SHIFT_STATES)[number]
export type NewShift = { staff: string; starts: string; ends: string }
export type ShiftRecord = NewShift & {
  id: string
  version: number
  created_at: string
  updated_at: string
  state: ShiftState
}
export type ShiftFilters = { staff?: string; state?: ShiftState }

export const MAX_SHIFT_HOURS = 24
/** How long before its start a shift may be checked in. */
export const EARLY_CHECK_IN_MINUTES = 30
const only = (body: unknown, keys: string[]) => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !keys.includes(k))) throw new InvalidInput()
  return b
}
export function shiftOf(body: unknown): NewShift {
  const b = only(body, ['staff', 'starts', 'ends'])
  if (typeof b.staff !== 'string' || !isUuid(b.staff)) throw new InvalidInput()
  if (typeof b.starts !== 'string' || typeof b.ends !== 'string') throw new InvalidInput()
  if (!isInstant(b.starts) || !isInstant(b.ends)) throw new InvalidInput()
  const starts = new Date(b.starts).toISOString(),
    ends = new Date(b.ends).toISOString()
  if (ends <= starts || Date.parse(ends) - Date.parse(starts) > MAX_SHIFT_HOURS * 3600000)
    throw new InvalidInput()
  return { staff: b.staff.toLowerCase(), starts, ends }
}
export function cancellationOf(body: unknown): { reason: string } {
  const b = only(body, ['reason'])
  const reason = typeof b.reason === 'string' ? b.reason.trim() : ''
  if (reason.length < 1 || reason.length > 500) throw new InvalidInput()
  return { reason }
}
export function shiftFiltersOf(q: Record<string, unknown>): ShiftFilters {
  const f: ShiftFilters = {}
  if (q.staff !== undefined) {
    if (typeof q.staff !== 'string' || !isUuid(q.staff)) throw new InvalidInput()
    f.staff = q.staff.toLowerCase()
  }
  if (q.state !== undefined) {
    if (!SHIFT_STATES.includes(q.state as ShiftState)) throw new InvalidInput()
    f.state = q.state as ShiftState
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const shiftListing = (f: ShiftFilters) => 'shifts:' + JSON.stringify([f.staff, f.state])
