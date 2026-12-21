import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type {
  FieldReport,
  FieldReportFilters,
  NewFieldReport,
  TowDecision,
} from '../../domain/rules/field-report.rules'
import type { JobReach } from './dispatch-create.port'

export type CreateReportRefusal =
  | 'conflict'
  | 'not_found'
  | 'not_inspector'
  | 'dispatch_not_active'
  | 'invalid_work'
  | 'invalid_completed'
export type TowDecisionRefusal = 'conflict' | 'not_found' | 'stale' | 'not_tow' | 'decision_exists'
export type ReportOutcome<R extends string> =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: R }
/** `all` sees every report; otherwise the caller sees the reports of dispatches they are on the crew of. */
export interface FieldReportPort {
  list(
    p: Page & { limit: number },
    f: FieldReportFilters,
    self: string,
    all: boolean,
  ): Promise<(FieldReport & { mark: string })[]>
  find(id: string, self: string, all: boolean): Promise<FieldReport | null>
  create(i: {
    value: NewFieldReport
    principal: string
    all: boolean
    key: string
    requestHash: string
    correlation: string
  }): Promise<ReportOutcome<CreateReportRefusal>>
  decideTow(i: {
    id: string
    version: number
    value: TowDecision
    principal: string
    reach: JobReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<ReportOutcome<TowDecisionRefusal>>
}
