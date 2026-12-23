import type { Page } from '../../../../shared/paging'
import type { Allocation, AllocationFilters } from '../../domain/rules/allocation.rules'
import type { AdjustmentReach } from './adjustment.port'

export interface AllocationPort {
  list(
    p: Page & { limit: number },
    f: AllocationFilters,
    self: string,
    r: AdjustmentReach,
  ): Promise<(Allocation & { mark: string })[]>
  find(id: string, self: string, r: AdjustmentReach): Promise<Allocation | null>
}
