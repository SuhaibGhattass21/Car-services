import { InvalidInput } from '../../../shared/errors'
import { isInstant, isUuid } from '../../../shared/paging'

export const LEAVE_STATES = ['pending', 'approved', 'rejected', 'cancelled'] as const
export type LeaveState = (typeof LEAVE_STATES)[number]
export type NewLeave = { staff: string; starts: string; ends: string; category: string; reason?: string }
export type Leave = NewLeave & {
  id: string
  version: number
  created_at: string
  updated_at: string
  reviewer?: string
  state: LeaveState
}
export type LeaveFilters = { staff?: string; reviewer?: string; state?: LeaveState }

const MAX_DAYS = 366
const only = (body: unknown, keys: string[]) => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !keys.includes(k))) throw new InvalidInput()
  return b
}
const text = (v: unknown, max: number, required: boolean) => {
  if (v === undefined && !required) return undefined
  const t = typeof v === 'string' ? v.trim() : ''
  if (t.length < 1 || t.length > max) throw new InvalidInput()
  return t
}
export function leaveOf(body: unknown): NewLeave {
  const b = only(body, ['staff', 'starts', 'ends', 'category', 'reason'])
  if (typeof b.staff !== 'string' || !isUuid(b.staff)) throw new InvalidInput()
  if (typeof b.starts !== 'string' || typeof b.ends !== 'string') throw new InvalidInput()
  if (!isInstant(b.starts) || !isInstant(b.ends)) throw new InvalidInput()
  const starts = new Date(b.starts).toISOString(),
    ends = new Date(b.ends).toISOString()
  if (ends <= starts || Date.parse(ends) - Date.parse(starts) > MAX_DAYS * 86400000)
    throw new InvalidInput()
  const reason = text(b.reason, 500, false)
  return {
    staff: b.staff.toLowerCase(),
    starts,
    ends,
    category: text(b.category, 60, true) as string,
    ...(reason === undefined ? {} : { reason }),
  }
}
export function decisionOf(body: unknown): { decision: 'approve' | 'reject'; reason?: string } {
  const b = only(body, ['decision', 'reason'])
  if (b.decision !== 'approve' && b.decision !== 'reject') throw new InvalidInput()
  // A refusal has to say why, as the staff member will read it.
  const reason = text(b.reason, 500, b.decision === 'reject')
  return { decision: b.decision, ...(reason === undefined ? {} : { reason }) }
}
export function withdrawalOf(body: unknown): { reason: string } {
  const b = only(body, ['reason'])
  return { reason: text(b.reason, 500, true) as string }
}
export function leaveFiltersOf(q: Record<string, unknown>): LeaveFilters {
  const f: LeaveFilters = {}
  for (const k of ['staff', 'reviewer'] as const) {
    const v = q[k]
    if (v === undefined) continue
    if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
    f[k] = v.toLowerCase()
  }
  if (q.state !== undefined) {
    if (!LEAVE_STATES.includes(q.state as LeaveState)) throw new InvalidInput()
    f.state = q.state as LeaveState
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const leaveListing = (f: LeaveFilters) =>
  'leave-requests:' + JSON.stringify([f.staff, f.reviewer, f.state])
