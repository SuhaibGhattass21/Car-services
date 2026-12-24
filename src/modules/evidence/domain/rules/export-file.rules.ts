import type { ExportFilters } from './export.rules'

/** How long a finished export can be downloaded. The grant ends with it. */
export const EXPORT_TTL_HOURS = 24
/** A running export that has not moved for this long is taken as abandoned by a crashed worker. */
export const EXPORT_STALE_MINUTES = 10
/** Rows an export may hold, and rows it may scan to find them; beyond this the request must be narrowed. */
export const EXPORT_MAX_ROWS = 50_000
export const EXPORT_MAX_SCAN = 200_000

export type ExportColumn = { key: string; label: string }
/**
 * The columns each report shows, and only these. Proof files, destination accounts and internal evidence
 * references never leave the system in a file. Money is EGP minor units.
 */
export const EXPORT_COLUMNS: Record<string, ExportColumn[]> = {
  invoices: [
    { key: 'ref', label: 'Reference' },
    { key: 'revision', label: 'Revision' },
    { key: 'job', label: 'Job' },
    { key: 'state', label: 'State' },
    { key: 'issued', label: 'Issued' },
    { key: 'currency', label: 'Currency' },
    { key: 'discount', label: 'Discount (minor units)' },
    { key: 'taxes', label: 'Taxes (minor units)' },
    { key: 'total', label: 'Total (minor units)' },
    { key: 'created_at', label: 'Created' },
  ],
  payments: [
    { key: 'id', label: 'Payment' },
    { key: 'request', label: 'Request' },
    { key: 'job', label: 'Job' },
    { key: 'method', label: 'Method' },
    { key: 'amount', label: 'Amount (minor units)' },
    { key: 'currency', label: 'Currency' },
    { key: 'payer', label: 'Payer' },
    { key: 'transaction_ref', label: 'Transaction reference' },
    { key: 'received', label: 'Received' },
    { key: 'verified', label: 'Verified' },
    { key: 'state', label: 'State' },
  ],
  adjustments: [
    { key: 'id', label: 'Adjustment' },
    { key: 'invoice', label: 'Invoice' },
    { key: 'payment', label: 'Payment' },
    { key: 'kind', label: 'Kind' },
    { key: 'amount', label: 'Amount (minor units)' },
    { key: 'reason', label: 'Reason' },
    { key: 'state', label: 'State' },
    { key: 'created_at', label: 'Created' },
  ],
  expenses: [
    { key: 'id', label: 'Expense' },
    { key: 'job', label: 'Job' },
    { key: 'purchase', label: 'Purchase' },
    { key: 'provider', label: 'Provider' },
    { key: 'payee', label: 'Payee' },
    { key: 'category', label: 'Category' },
    { key: 'amount', label: 'Amount (minor units)' },
    { key: 'incurred', label: 'Incurred' },
    { key: 'due', label: 'Due' },
    { key: 'document', label: 'Document' },
    { key: 'state', label: 'State' },
  ],
}
/** The date a period filter applies to, per report. */
export const EXPORT_PERIOD_FIELD: Record<string, string> = {
  invoices: 'created_at',
  payments: 'received',
  adjustments: 'created_at',
  expenses: 'incurred',
}
export const EXPORT_MEDIA: Record<string, { type: string; ext: string }> = {
  xlsx: { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx' },
  pdf: { type: 'application/pdf', ext: 'pdf' },
}
export type ExportCell = string | number | null
export type ExportDocument = { title: string; columns: ExportColumn[]; rows: ExportCell[][] }

/** Whether a record falls in the period and state the export asked for. Period start is inclusive, end exclusive. */
export function exportMatches(report: string, f: ExportFilters, row: Record<string, unknown>): boolean {
  if (f.status !== undefined && row.state !== f.status) return false
  const at = row[EXPORT_PERIOD_FIELD[report]]
  if (f.starts === undefined && f.ends === undefined) return true
  if (typeof at !== 'string') return false
  const t = Date.parse(at)
  if (f.starts !== undefined && t < Date.parse(f.starts + 'T00:00:00Z')) return false
  if (f.ends !== undefined && t >= Date.parse(f.ends + 'T00:00:00Z') + 86_400_000) return false
  return true
}
/** The table of an export: only the allow-listed columns, in order. */
export function exportDocument(report: string, rows: Record<string, unknown>[]): ExportDocument {
  const columns = EXPORT_COLUMNS[report]
  return {
    title: report.charAt(0).toUpperCase() + report.slice(1),
    columns,
    rows: rows.map((r) =>
      columns.map((c) => {
        const v = r[c.key]
        return typeof v === 'number' || typeof v === 'string' ? v : null
      }),
    ),
  }
}
