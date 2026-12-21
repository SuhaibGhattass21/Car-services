import type { Page } from '../../../../shared/paging'
import type { Dispatch, DispatchFilters } from '../../domain/rules/dispatch.rules'
import type { JobReach } from './dispatch-create.port'

export interface DispatchReadPort {
  list(
    p: Page & { limit: number },
    f: DispatchFilters,
    self: string,
    r: JobReach,
  ): Promise<(Dispatch & { mark: string })[]>
  find(id: string, self: string, r: JobReach): Promise<Dispatch | null>
}
