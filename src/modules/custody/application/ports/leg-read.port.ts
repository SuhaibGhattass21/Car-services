import type { Page } from '../../../../shared/paging'
import type { Leg, LegFilters } from '../../domain/rules/leg.rules'
import type { CustodyReach } from './custody-read.port'

export interface LegReadPort {
  list(
    p: Page & { limit: number },
    f: LegFilters,
    self: string,
    r: CustodyReach,
  ): Promise<(Leg & { mark: string })[]>
  find(id: string, self: string, r: CustodyReach): Promise<Leg | null>
}
