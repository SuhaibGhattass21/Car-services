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
