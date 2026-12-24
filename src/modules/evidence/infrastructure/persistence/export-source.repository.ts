import type { DataSource } from 'typeorm'
import type { Page } from '../../../../shared/paging'
import { AdjustmentRepository } from '../../../payments/infrastructure/persistence/adjustment.repository'
import { InvoiceRepository } from '../../../payments/infrastructure/persistence/invoice.repository'
import { PaymentReadRepository } from '../../../payments/infrastructure/persistence/payment-read.repository'
import { ExpenseRepository } from '../../../finance/infrastructure/persistence/expense.repository'
import {
  ExportTooLarge,
  type ExportReach,
  type ExportSource,
} from '../../application/ports/export-source.port'
import { EXPORT_MAX_ROWS, EXPORT_MAX_SCAN, exportMatches } from '../../domain/rules/export-file.rules'
import type { ExportFilters } from '../../domain/rules/export.rules'

type Row = Record<string, unknown> & { id: string; mark: string }
type Lister = (
  p: Page & { limit: number },
  f: { state?: string },
  self: string,
  r: ExportReach,
) => Promise<Row[]>
const PAGE = 200

/**
 * Reads each report through the repository of the screen that lists it, with the requester's own reach,
 * so an export can never show a record the requester could not open there.
 */
export class ExportSourceRepository implements ExportSource {
  private readonly lists: Record<string, Lister>
  constructor(db: DataSource) {
    const invoices = new InvoiceRepository(db),
      payments = new PaymentReadRepository(db),
      adjustments = new AdjustmentRepository(db),
      expenses = new ExpenseRepository(db)
    this.lists = {
      invoices: (p, f, s, r) => invoices.list(p, f, s, r) as Promise<Row[]>,
      payments: (p, f, s, r) => payments.list(p, f, s, r) as Promise<Row[]>,
      adjustments: (p, f, s, r) => adjustments.list(p, f, s, r) as Promise<Row[]>,
      expenses: (p, f, s, r) => expenses.list(p, f, s, r) as Promise<Row[]>,
    }
  }
  async rows(report: string, filters: ExportFilters, principal: string, reach: ExportReach) {
    const list = this.lists[report]
    if (!list) throw new Error('Unknown report')
    const out: Record<string, unknown>[] = []
    let scanned = 0,
      after: [string, string] | undefined
    for (;;) {
      const page = await list(
        { limit: PAGE, after },
        filters.status ? { state: filters.status } : {},
        principal,
        reach,
      )
      scanned += page.length
      for (const { mark: _mark, ...row } of page) if (exportMatches(report, filters, row)) out.push(row)
      if (out.length > EXPORT_MAX_ROWS || scanned > EXPORT_MAX_SCAN) throw new ExportTooLarge()
      if (page.length < PAGE) return out
      const last = page[page.length - 1]
      after = [last.mark, last.id]
    }
  }
}
