import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type {
  NewSettlement,
  Settlement,
  SettlementFilters,
  SettlementPayment,
  SettlementReversal,
} from '../../domain/rules/settlement.rules'
import type { ExpenseReach } from './expense.port'

export type SettlementDone = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: string }
type Common = {
  principal: string
  reach: ExpenseReach
  key: string
  requestHash: string
  correlation: string
}
export interface SettlementPort {
  list(
    p: Page & { limit: number },
    f: SettlementFilters,
    self: string,
    r: ExpenseReach,
  ): Promise<(Settlement & { mark: string })[]>
  find(id: string, self: string, r: ExpenseReach): Promise<Settlement | null>
  create(i: Common & { id: string; value: NewSettlement }): Promise<SettlementDone>
  approve(i: Common & { id: string; version: number }): Promise<SettlementDone>
  pay(i: Common & { id: string; version: number; value: SettlementPayment }): Promise<SettlementDone>
  reverse(
    i: Common & { id: string; version: number; value: SettlementReversal },
  ): Promise<SettlementDone>
}
