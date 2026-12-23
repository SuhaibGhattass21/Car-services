import type { Page } from '../../../../shared/paging'
import type { InvoiceLine, InvoiceLineFilters } from '../../domain/rules/invoice-line.rules'
import type { AdjustmentReach } from './adjustment.port'

export interface InvoiceLinePort {
  list(
    p: Page & { limit: number },
    f: InvoiceLineFilters,
    self: string,
    r: AdjustmentReach,
  ): Promise<(InvoiceLine & { mark: string })[]>
  find(id: string, self: string, r: AdjustmentReach): Promise<InvoiceLine | null>
}
