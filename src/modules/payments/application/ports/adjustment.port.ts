import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type {
  Adjustment,
  AdjustmentApply,
  AdjustmentFilters,
  NewAdjustment,
} from '../../domain/rules/adjustment.rules'

export type AdjustmentReach = { all: boolean; department: boolean; assigned: boolean }
export type AdjustmentDone = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: string }
type Common = {
  principal: string
  reach: AdjustmentReach
  key: string
  requestHash: string
  correlation: string
}
export interface AdjustmentPort {
  list(
    p: Page & { limit: number },
    f: AdjustmentFilters,
    self: string,
    r: AdjustmentReach,
  ): Promise<(Adjustment & { mark: string })[]>
  find(id: string, self: string, r: AdjustmentReach): Promise<Adjustment | null>
  create(i: Common & { value: NewAdjustment }): Promise<AdjustmentDone>
  apply(i: Common & { id: string; version: number; value: AdjustmentApply }): Promise<AdjustmentDone>
}
