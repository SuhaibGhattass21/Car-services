import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

export type JobHold = {
  id: string
  version: number
  created_at: string
  updated_at: string
  request: string
  job?: string
  work?: string
  department: string
  reason: string
  next_action: string
  opened: string
  cleared?: string
  cleared_by?: string
}
const KEYS = ['request', 'job', 'work', 'department', 'cleared_by'] as const
export type JobHoldFilters = Partial<Record<(typeof KEYS)[number], string>>
export const JOB_HOLD_FILTERS: string[] = [...KEYS]
export function jobHoldFiltersOf(q: Record<string, unknown>): JobHoldFilters {
  const f: JobHoldFilters = {}
  for (const k of KEYS)
    if (q[k] !== undefined) {
      if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
      f[k] = (q[k] as string).toLowerCase()
    }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const jobHoldListing = (f: JobHoldFilters) => 'job-holds:' + JSON.stringify(KEYS.map((k) => f[k]))
export function clearanceOf(body: unknown) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => k !== 'evidence')) throw new InvalidInput()
  if (typeof b.evidence !== 'string' || b.evidence.trim().length < 1 || b.evidence.length > 2000)
    throw new InvalidInput()
  return { evidence: b.evidence.trim() }
}
export function newHoldOf(body: unknown) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['reason', 'next_action', 'work'].includes(k)))
    throw new InvalidInput()
  const text = (v: unknown) => {
    if (typeof v !== 'string' || v.trim().length < 1 || v.length > 1000) throw new InvalidInput()
    return v.trim()
  }
  const h: { reason: string; next_action: string; work?: string } = {
    reason: text(b.reason),
    next_action: text(b.next_action),
  }
  if (b.work !== undefined) {
    if (typeof b.work !== 'string' || !isUuid(b.work)) throw new InvalidInput()
    h.work = b.work.toLowerCase()
  }
  return h
}
