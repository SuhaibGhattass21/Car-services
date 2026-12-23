import type { Page } from '../../../../shared/paging'
import type {
  Invoice,
  NewInvoice,
  InvoiceFilters,
  InvoiceReceipt,
  InvoiceSummary,
} from '../../domain/rules/invoice.rules'
import type { AdjustmentDone, AdjustmentReach } from './adjustment.port'

/** Staff reach by job; a customer reaches the issued invoices of their own requests. */
export type InvoiceReach = AdjustmentReach & { customer?: boolean }
export interface InvoicePort {
  list(
    p: Page & { limit: number },
    f: InvoiceFilters,
    self: string,
    r: InvoiceReach,
  ): Promise<(Invoice & { mark: string })[]>
  find(id: string, self: string, r: InvoiceReach): Promise<Invoice | null>
  summary(id: string, self: string, r: InvoiceReach): Promise<InvoiceSummary | null>
  receipt(id: string, self: string, r: InvoiceReach): Promise<InvoiceReceipt | null>
  issue(i: {
    principal: string
    reach: InvoiceReach
    key: string
    requestHash: string
    correlation: string
    id: string
    version: number
  }): Promise<AdjustmentDone>
  build(i: {
    principal: string
    reach: InvoiceReach
    key: string
    requestHash: string
    correlation: string
    job: string
    value: NewInvoice
  }): Promise<AdjustmentDone>
}
