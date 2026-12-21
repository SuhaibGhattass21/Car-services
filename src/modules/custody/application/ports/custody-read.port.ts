import type { Page } from '../../../../shared/paging'
import type { Custody, CustodyFilters } from '../../domain/rules/custody.rules'

/** Which jobs a staff member reaches: all, or those they coordinate or hold a task on. */
export type CustodyReach = { all: boolean; department: boolean; assigned: boolean }
export interface CustodyReadPort {
  list(
    p: Page & { limit: number },
    f: CustodyFilters,
    self: string,
    r: CustodyReach,
  ): Promise<(Custody & { mark: string })[]>
  find(id: string, self: string, r: CustodyReach): Promise<Custody | null>
}
