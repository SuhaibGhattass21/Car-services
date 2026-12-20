import { InvalidInput } from '../../../shared/errors'
import { isInstant, isUuid } from '../../../shared/paging'

export const ATTENDANCE_STATES = ['open', 'submitted', 'approved', 'returned'] as const
export type AttendanceState = (typeof ATTENDANCE_STATES)[number]
export type Attendance = {
  id: string
  version: number
  created_at: string
  updated_at: string
  shift: string
  check_in: string
  check_out?: string
  reviewer?: string
  state: AttendanceState
}
export type AttendanceFilters = { shift?: string; reviewer?: string; state?: AttendanceState }

/** Optional list filters. Shape of the page parameters is checked by pageOf. */
export function attendanceFiltersOf(q: Record<string, unknown>): AttendanceFilters {
  const f: AttendanceFilters = {}
  for (const k of ['shift', 'reviewer'] as const) {
    const v = q[k]
    if (v === undefined) continue
    if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
    f[k] = v.toLowerCase()
  }
  if (q.state !== undefined) {
    if (!ATTENDANCE_STATES.includes(q.state as AttendanceState)) throw new InvalidInput()
    f.state = q.state as AttendanceState
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const attendanceListing = (f: AttendanceFilters) =>
  'attendance:' + JSON.stringify([f.shift, f.reviewer, f.state])

const only = (body: unknown, keys: string[]) => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !keys.includes(k))) throw new InvalidInput()
  return b
}
const reasonOf = (v: unknown, required: boolean) => {
  if (v === undefined && !required) return undefined
  const t = typeof v === 'string' ? v.trim() : ''
  if (t.length < 1 || t.length > 500) throw new InvalidInput()
  return t
}
export function correctionOf(body: unknown) {
  const b = only(body, ['check_in', 'check_out', 'reason'])
  if (typeof b.check_in !== 'string' || typeof b.check_out !== 'string') throw new InvalidInput()
  if (!isInstant(b.check_in) || !isInstant(b.check_out)) throw new InvalidInput()
  const check_in = new Date(b.check_in).toISOString(),
    check_out = new Date(b.check_out).toISOString()
  if (check_out < check_in) throw new InvalidInput()
  return { check_in, check_out, reason: reasonOf(b.reason, true) as string }
}
export function reviewOf(body: unknown): { decision: 'approve' | 'return'; reason?: string } {
  const b = only(body, ['decision', 'reason'])
  if (b.decision !== 'approve' && b.decision !== 'return') throw new InvalidInput()
  return { decision: b.decision, reason: reasonOf(b.reason, false) }
}
