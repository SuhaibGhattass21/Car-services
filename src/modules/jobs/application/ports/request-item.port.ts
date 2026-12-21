import { type Page } from '../../../../shared/paging'
import { type RequestItem, type RequestItemFilters } from '../../domain/rules/request-item.rules'

/** Which items a staff member reaches: all, or those of requests their department or they hold a task on. */
export type RequestItemReach = { all: boolean; department: boolean; assigned: boolean }
export interface RequestItemPort {
  list(
    p: Page & { limit: number },
    f: RequestItemFilters,
    self: string,
    r: RequestItemReach,
  ): Promise<(RequestItem & { mark: string })[]>
  find(id: string, self: string, r: RequestItemReach): Promise<RequestItem | null>
}
