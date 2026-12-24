import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type { Expense, ExpenseFilters, NewExpense } from '../../domain/rules/expense.rules'

export type ExpenseReach = { all: boolean; department: boolean; assigned: boolean }
export type ExpenseDone = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: string }
type Common = {
  principal: string
  reach: ExpenseReach
  key: string
  requestHash: string
  correlation: string
}
export type ExpenseAction = 'approve' | 'dispute' | 'void'
export interface ExpensePort {
  list(
    p: Page & { limit: number },
    f: ExpenseFilters,
    self: string,
    r: ExpenseReach,
  ): Promise<(Expense & { mark: string })[]>
  find(id: string, self: string, r: ExpenseReach): Promise<Expense | null>
  create(i: Common & { id: string; value: NewExpense }): Promise<ExpenseDone>
  act(
    i: Common & { id: string; version: number; action: ExpenseAction; reason?: string },
  ): Promise<ExpenseDone>
}
