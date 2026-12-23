import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

/** An invoice line as it is read back: the approved charge's origin and snapshot. Money is EGP minor units. */
export type InvoiceLine = {
  id: string
  version: number
  created_at: string
  updated_at: string
  invoice: string
  quote_line?: string
  component?: string
  description: string
  qty: number
  price: number
  discount: number
  total: number
}
export const INVOICE_LINE_FILTERS = ['invoice', 'quote_line', 'component']
export type InvoiceLineFilters = Partial<Record<'invoice' | 'quote_line' | 'component', string>>
export function invoiceLineFiltersOf(q: Record<string, unknown>): InvoiceLineFilters {
  const f: InvoiceLineFilters = {}
  for (const k of INVOICE_LINE_FILTERS as (keyof InvoiceLineFilters)[]) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const invoiceLineListing = (f: InvoiceLineFilters) =>
  'invoice-lines:' + JSON.stringify(INVOICE_LINE_FILTERS.map((k) => f[k as keyof InvoiceLineFilters]))
