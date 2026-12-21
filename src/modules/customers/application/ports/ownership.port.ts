import { type Page } from '../../../../shared/paging'
import { type Ownership, type OwnershipFilters } from '../../domain/rules/ownership.rules'

/** Which ownerships a staff member reaches: all, or those of vehicles on tasks their department or they hold. */
export type OwnershipReach = { all: boolean; department: boolean; assigned: boolean }
export interface OwnershipPort {
  list(
    p: Page & { limit: number },
    f: OwnershipFilters,
    self: string,
    r: OwnershipReach,
  ): Promise<(Ownership & { mark: string })[]>
  find(id: string, self: string, r: OwnershipReach): Promise<Ownership | null>
}
