import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type {
  CashBatch,
  CashBatchFilters,
  CashBatchSettle,
  CashBatchSummary,
  NewCashBatch,
} from '../../domain/rules/cash-batch.rules'
import type { AdjustmentDone, AdjustmentReach } from './adjustment.port'

export type CashBatchDone = AdjustmentDone
type Common = { principal: string; key: string; requestHash: string; correlation: string }
export interface CashBatchPort {
  list(
    p: Page & { limit: number },
    f: CashBatchFilters,
    self: string,
    r: AdjustmentReach,
  ): Promise<(CashBatch & { mark: string })[]>
  find(id: string, self: string, r: AdjustmentReach): Promise<CashBatch | null>
  summary(id: string, self: string, r: AdjustmentReach): Promise<CashBatchSummary | null>
  create(i: Common & { value: NewCashBatch }): Promise<CashBatchDone>
  settle(
    i: Common & { reach: AdjustmentReach; id: string; version: number; value: CashBatchSettle },
  ): Promise<CashBatchDone>
}
export type { Receipt }
