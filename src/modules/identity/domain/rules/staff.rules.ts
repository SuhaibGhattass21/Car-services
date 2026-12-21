import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export type NewStaff = {
  actor: string
  employee_no: string
  full_name: string
  phone: string
  contact?: string
  department: string
  manager?: string
  job_title: string
  employment: 'employee' | 'contractor'
  start_date: string
  end_date?: string
  active: boolean
}
export type Staff = NewStaff & { id: string; version: number; created_at: string; updated_at: string }
export type StaffFilters = { actor?: string; department?: string; manager?: string }

const KEYS = [
  'actor',
  'employee_no',
  'full_name',
  'phone',
  'contact',
  'department',
  'manager',
  'job_title',
  'employment',
  'start_date',
  'end_date',
  'active',
]
/** A real calendar day written as YYYY-MM-DD. */
export function isDay(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(s)) return false
  const d = new Date(s + 'T00:00:00Z')
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s
}
export function staffOf(body: unknown): NewStaff {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !KEYS.includes(k))) throw new InvalidInput()
  const text = (v: unknown, max: number, optional = false): string | undefined => {
    if (v === undefined && optional) return undefined
    if (typeof v !== 'string') throw new InvalidInput()
    const t = v.trim()
    if (t.length < 1 || t.length > max) throw new InvalidInput()
    return t
  }
  const id = (v: unknown, optional = false): string | undefined => {
    if (v === undefined && optional) return undefined
    if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
    return v.toLowerCase()
  }
  const phone = text(b.phone, 16) as string
  if (!/^\+[1-9][0-9]{6,14}$/.test(phone)) throw new InvalidInput()
  if (b.employment !== 'employee' && b.employment !== 'contractor') throw new InvalidInput()
  if (typeof b.active !== 'boolean') throw new InvalidInput()
  if (!isDay(b.start_date) || (b.end_date !== undefined && !isDay(b.end_date))) throw new InvalidInput()
  if (b.end_date !== undefined && (b.end_date as string) < b.start_date) throw new InvalidInput()
  return {
    actor: id(b.actor) as string,
    employee_no: text(b.employee_no, 40) as string,
    full_name: text(b.full_name, 200) as string,
    phone,
    ...(b.contact === undefined ? {} : { contact: text(b.contact, 500) as string }),
    department: id(b.department) as string,
    ...(b.manager === undefined ? {} : { manager: id(b.manager) as string }),
    job_title: text(b.job_title, 120) as string,
    employment: b.employment,
    start_date: b.start_date,
    ...(b.end_date === undefined ? {} : { end_date: b.end_date as string }),
    active: b.active,
  }
}
/** Optional list filters, already checked by pageOf for shape. Each must be a uuid. */
export function staffFiltersOf(q: Record<string, unknown>): StaffFilters {
  const f: StaffFilters = {}
  for (const k of ['actor', 'department', 'manager'] as const) {
    const v = q[k]
    if (v === undefined) continue
    if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
    f[k] = v.toLowerCase()
  }
  return f
}
export function suspendOf(body: unknown): { reason: string } {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => k !== 'reason')) throw new InvalidInput()
  const reason = typeof b.reason === 'string' ? b.reason.trim() : ''
  if (reason.length < 1 || reason.length > 500) throw new InvalidInput()
  return { reason }
}
/** Cursors are bound to the filters of the listing they came from. */
export const staffListing = (f: StaffFilters) =>
  'staff:' + JSON.stringify([f.actor, f.department, f.manager])
