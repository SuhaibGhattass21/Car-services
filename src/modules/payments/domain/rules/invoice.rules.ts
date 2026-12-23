import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export const INVOICE_STATES = ['draft', 'issued', 'superseded', 'settled']
/** An invoice as it is read back: one versioned operational statement per job. Money is EGP minor units. */
export type Invoice = {
  id: string
  version: number
  created_at: string
  updated_at: string
  ref: string
  revision: number
  job: string
  previous?: string
  issued?: string
  currency: string
  discount: number
  taxes: number
  total: number
  state: string
}
export type InvoiceSummary = {
  id: string
  ref: string
  job: string
  revision: number
  issued?: string
  currency: string
  discount: number
  taxes: number
  total: number
  state: string
  paid: number
  outstanding: number
  lines: {
    id: string
    description: string
    qty: number
    price: number
    discount: number
    total: number
  }[]
}
export type InvoiceReceipt = {
  id: string
  ref: string
  revision: number
  total: number
  currency: string
  payments: { payment: string; method: string; amount: number; verified: string }[]
}
export const INVOICE_FILTERS = ['job', 'previous', 'state']
export type InvoiceFilters = Partial<Record<'job' | 'previous' | 'state', string>>
export function invoiceFiltersOf(q: Record<string, unknown>): InvoiceFilters {
  const f: InvoiceFilters = {}
  for (const k of ['job', 'previous'] as const) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  if (q.state !== undefined) {
    if (!INVOICE_STATES.includes(q.state as string)) throw new InvalidInput()
    f.state = q.state as string
  }
  return f
}
export const invoiceListing = (f: InvoiceFilters) =>
  'invoices:' + JSON.stringify([f.job, f.previous, f.state])
/** What the lines add up to once the invoice-level discount and taxes are applied. */
export const invoiceTotalOf = (lines: number, discount: number, taxes: number) =>
  lines - discount + taxes

export type NewInvoice = {
  previous?: string
  source_lines: string[]
  fee_components: string[]
  reason?: string
}
const ids = (v: unknown) => {
  if (v === undefined) return []
  if (!Array.isArray(v) || v.length > 200) throw new InvalidInput()
  const out = v.map((x) => {
    if (typeof x !== 'string' || !isUuid(x)) throw new InvalidInput()
    return x.toLowerCase()
  })
  if (new Set(out).size !== out.length) throw new InvalidInput()
  return out
}
/** The charges Finance wants billed: accepted quote lines and accepted fee components, each named once. */
export function newInvoiceOf(body: unknown): NewInvoice {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['previous', 'source_lines', 'fee_components', 'reason'].includes(k)))
    throw new InvalidInput()
  const v: NewInvoice = { source_lines: ids(b.source_lines), fee_components: ids(b.fee_components) }
  if (v.source_lines.length + v.fee_components.length === 0) throw new InvalidInput()
  if (b.previous !== undefined) {
    if (typeof b.previous !== 'string' || !isUuid(b.previous)) throw new InvalidInput()
    v.previous = b.previous.toLowerCase()
  }
  if (b.reason !== undefined) {
    if (typeof b.reason !== 'string' || b.reason.trim().length < 1 || b.reason.trim().length > 2000)
      throw new InvalidInput()
    v.reason = b.reason.trim()
  }
  // A revision must say why the issued invoice is being replaced.
  if (v.previous && !v.reason) throw new InvalidInput()
  return v
}
