import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type {
  CaseAssessment,
  CaseFilters,
  CustomerCaseView,
  NewCase,
  SupportCase,
} from '../../domain/rules/support-case.rules'
import type { Reach } from './qc.port'

export type CaseDone = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: string }
type Common = { principal: string; reach: Reach; key: string; requestHash: string; correlation: string }
export interface SupportCasePort {
  list(
    p: Page & { limit: number },
    f: CaseFilters,
    self: string,
    r: Reach,
  ): Promise<(SupportCase & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<SupportCase | null>
  /** The owner's own case, public outcome only; `null` when it is not theirs. */
  customerView(id: string, principal: string): Promise<(CustomerCaseView & { version: number }) | null>
  create(i: Common & { id: string; customer: boolean; value: NewCase }): Promise<CaseDone>
  assess(i: Common & { id: string; version: number; value: CaseAssessment }): Promise<CaseDone>
  resolve(i: Common & { id: string; version: number; resolution: string }): Promise<CaseDone>
  close(i: Common & { id: string; version: number; outcome: string }): Promise<CaseDone>
}
