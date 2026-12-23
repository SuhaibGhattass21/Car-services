import type { Receipt } from '../../../../shared/receipt'
import type { ExportStatus, NewExport } from '../../domain/rules/export.rules'

export type ExportOutcome = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: string }
export interface ExportPort {
  create(i: {
    principal: string
    key: string
    requestHash: string
    correlation: string
    id: string
    value: NewExport
  }): Promise<ExportOutcome>
  /** The export of this requester only; the state reads `expired` once its download window has passed. */
  status(id: string, principal: string): Promise<(ExportStatus & { report: string }) | null>
}
