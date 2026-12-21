import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'
import { REPAIR_RESULTS, type RepairResult } from '../enums/repair-result.enum'

export type RepairLog = {
  id: string
  version: number
  created_at: string
  updated_at: string
  work: string
  technician: string
  provider?: string
  performed: string
  tests: string
  result: RepairResult
  completed: string
  rating?: number
  outcome?: string
}
export const REPAIR_LOG_FILTERS = ['work', 'technician', 'provider']
export type RepairLogFilters = Partial<Record<'work' | 'technician' | 'provider', string>>
export function repairLogFiltersOf(q: Record<string, unknown>): RepairLogFilters {
  const f: RepairLogFilters = {}
  for (const k of REPAIR_LOG_FILTERS as ('work' | 'technician' | 'provider')[]) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const repairLogListing = (f: RepairLogFilters) =>
  'repair-logs:' + JSON.stringify([f.work, f.technician, f.provider])

export type NewRepairLog = {
  work: string
  provider?: string
  performed: string
  tests: string
  result: RepairResult
  completed: string
  rating?: number
  outcome?: string
}
/** The ratings a technician may give the work, 0 to 5. */
export const MAX_RATING = 5
/** How far ahead of the server clock a completion time may be. */
export const COMPLETED_SKEW_MS = 60_000
const text = (v: unknown, max = 4000) => {
  if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > max) throw new InvalidInput()
  return v.trim()
}
const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
export function newRepairLogOf(body: unknown): NewRepairLog {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  const allowed = ['work', 'provider', 'performed', 'tests', 'result', 'completed', 'rating', 'outcome']
  if (Object.keys(b).some((k) => !allowed.includes(k))) throw new InvalidInput()
  if (!(REPAIR_RESULTS as readonly string[]).includes(b.result as string)) throw new InvalidInput()
  if (typeof b.completed !== 'string' || !isInstant(b.completed)) throw new InvalidInput()
  const v: NewRepairLog = {
    work: id(b.work),
    performed: text(b.performed),
    tests: text(b.tests),
    result: b.result as RepairResult,
    completed: new Date(b.completed).toISOString(),
  }
  if (b.provider !== undefined) v.provider = id(b.provider)
  if (b.outcome !== undefined) v.outcome = text(b.outcome)
  if (b.rating !== undefined) {
    if (!Number.isInteger(b.rating) || (b.rating as number) < 0 || (b.rating as number) > MAX_RATING)
      throw new InvalidInput()
    v.rating = b.rating as number
  }
  return v
}
