import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

/**
 * Reports that can be exported (BR-FIN-12 accountant data), each with the read operation the requester
 * must already hold: an export grants no right the requester does not have on screen.
 */
export const EXPORT_REPORTS: Record<string, string> = {
  invoices: 'get_invoices',
  payments: 'get_payments',
  adjustments: 'get_adjustments',
  expenses: 'get_expenses',
}
export const EXPORT_FORMATS = ['pdf', 'xlsx']
export const EXPORT_STATES = ['queued', 'running', 'ready', 'failed', 'expired']
export type ExportFilters = { starts?: string; ends?: string; department?: string; status?: string }
export type NewExport = { report: string; filters: ExportFilters; format: string }
export type ExportStatus = { id: string; state: string; asset?: string; expires?: string }

const day = (v: unknown) => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new InvalidInput()
  const t = Date.parse(v + 'T00:00:00Z')
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== v) throw new InvalidInput()
  return v
}
/** Only named fields are accepted; anything else is refused rather than stored. */
export function newExportOf(body: unknown): NewExport {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['report', 'filters', 'format'].includes(k))) throw new InvalidInput()
  if (typeof b.report !== 'string' || !Object.hasOwn(EXPORT_REPORTS, b.report)) throw new InvalidInput()
  if (typeof b.format !== 'string' || !EXPORT_FORMATS.includes(b.format)) throw new InvalidInput()
  const f = b.filters ?? {}
  if (typeof f !== 'object' || f === null || Array.isArray(f)) throw new InvalidInput()
  const raw = f as Record<string, unknown>
  if (Object.keys(raw).some((k) => !['starts', 'ends', 'department', 'status'].includes(k)))
    throw new InvalidInput()
  const filters: ExportFilters = {}
  if (raw.starts !== undefined) filters.starts = day(raw.starts)
  if (raw.ends !== undefined) filters.ends = day(raw.ends)
  if (filters.starts && filters.ends && filters.starts > filters.ends) throw new InvalidInput()
  if (raw.department !== undefined) {
    if (typeof raw.department !== 'string' || !isUuid(raw.department)) throw new InvalidInput()
    filters.department = raw.department.toLowerCase()
  }
  if (raw.status !== undefined) {
    if (typeof raw.status !== 'string' || !/^[a-z_]{1,40}$/.test(raw.status)) throw new InvalidInput()
    filters.status = raw.status
  }
  return { report: b.report, filters, format: b.format }
}
