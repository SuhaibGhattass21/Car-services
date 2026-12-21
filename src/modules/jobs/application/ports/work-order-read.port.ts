import type { Page } from '../../../../shared/paging'
import type { WorkOrder, WorkOrderFilters } from '../../domain/rules/work-order.rules'
import type { JobReach } from './job.port'

export interface WorkOrderReadPort {
  list(
    p: Page & { limit: number },
    f: WorkOrderFilters,
    self: string,
    r: JobReach,
  ): Promise<(WorkOrder & { mark: string })[]>
  find(id: string, self: string, r: JobReach): Promise<WorkOrder | null>
}
