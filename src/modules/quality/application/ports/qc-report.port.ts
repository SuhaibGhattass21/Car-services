import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type {
  QcDecision,
  QcDisclosure,
  QcReportFilters,
  QcReportRecord,
  Routed,
} from '../../domain/rules/qc-report.rules'
import type { Reach } from './qc.port'

type Common = { principal: string; reach: Reach; key: string; requestHash: string; correlation: string }
export type ReportDone = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: string }
export type RouteDone = { outcome: 'done' | 'replay'; receipt: Routed } | { outcome: string }
export interface QcReportPort {
  list(
    p: Page & { limit: number },
    f: QcReportFilters,
    self: string,
    r: Reach,
  ): Promise<(QcReportRecord & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<QcReportRecord | null>
  decide(i: Common & { id: string; version: number; value: QcDecision }): Promise<ReportDone>
  disclose(i: Common & { id: string; value: QcDisclosure }): Promise<ReportDone>
  route(i: Common & { id: string }): Promise<RouteDone>
}
