import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'

/**
 * The reports that can be read, each with the read operation the caller must already hold. A report shows
 * nothing a caller could not open record by record. Exact SLA durations are not approved (OP-06), so
 * lateness is reported only from recorded due times.
 */
export const REPORTS: Record<string, { reads: string; about: string }> = {
  jobs_by_state: { reads: 'get_jobs', about: 'Jobs created in the period, by state' },
  work_orders_by_state: {
    reads: 'get_work_orders',
    about: 'Work orders created in the period, by state',
  },
  invoices_by_state: {
    reads: 'get_invoices',
    about: 'Invoices created in the period, by state, with totals',
  },
  dispatches_by_state: { reads: 'get_dispatches', about: 'Dispatches created in the period, by state' },
  // Reconciliation of what jobs cost against what partners are owed and have been paid (BR-FIN-10).
  payables_outstanding: {
    reads: 'get_expenses',
    about: 'Approved expenses not yet settled, by payee, with the amount still owed',
  },
  job_costs: { reads: 'get_expenses', about: 'Approved expenses charged to each job' },
  advances_unallocated: {
    reads: 'get_settlements',
    about: 'Money paid to a partner in advance and not yet matched to its expenses, by payee',
  },
  tasks_overdue: { reads: 'get_tasks', about: 'Open tasks past their recorded due time, by department' },
}
export const reportKnown = (key: string) => Object.hasOwn(REPORTS, key)
/** One aggregate row. Money is signed EGP minor units; the group names what it counts. */
export type Metric = {
  code: string
  unit: string
  group?: string
  count?: number
  signed_amount?: number
}
export const MAX_PERIOD_DAYS = 366
export type ReportQuery = { starts: string; ends: string; department?: string }
export const REPORT_PARAMS = ['starts', 'ends', 'department']
export function reportQueryOf(q: Record<string, unknown>): ReportQuery {
  const { starts, ends, department } = q
  if (typeof starts !== 'string' || !isInstant(starts) || typeof ends !== 'string' || !isInstant(ends))
    throw new InvalidInput()
  const a = Date.parse(starts),
    b = Date.parse(ends)
  if (!(a < b) || b - a > MAX_PERIOD_DAYS * 86400000) throw new InvalidInput()
  const v: ReportQuery = { starts: new Date(a).toISOString(), ends: new Date(b).toISOString() }
  if (department !== undefined) {
    if (typeof department !== 'string' || !isUuid(department)) throw new InvalidInput()
    v.department = department.toLowerCase()
  }
  return v
}
export const reportListing = (key: string, q: ReportQuery) =>
  'report:' + key + JSON.stringify([q.starts, q.ends, q.department])
/** A report has few rows, so its cursor carries an offset in the instant slot of the shared cursor format. */
export const NIL_ID = '00000000-0000-0000-0000-000000000000'
export const offsetOf = (after?: [string, string]) => (after ? Date.parse(after[0]) : 0)
export const markOf = (offset: number) => new Date(offset).toISOString()
