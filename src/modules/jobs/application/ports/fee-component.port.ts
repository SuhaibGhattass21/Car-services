import { type Page } from '../../../../shared/paging'
import { type FeeComponent, type FeeComponentFilters } from '../../domain/rules/fee-component.rules'

/** Which components a staff member reaches: all, or those of offers on requests their department or they hold a task on. */
export type FeeComponentReach = { all: boolean; department: boolean; assigned: boolean }
export interface FeeComponentPort {
  list(
    p: Page & { limit: number },
    f: FeeComponentFilters,
    self: string,
    r: FeeComponentReach,
  ): Promise<(FeeComponent & { mark: string })[]>
  find(id: string, self: string, r: FeeComponentReach): Promise<FeeComponent | null>
}
