import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type { NewRepairLog, RepairLog, RepairLogFilters } from '../../domain/rules/repair-log.rules'
import type { WorkshopReach } from './diagnosis-read.port'

export type CreateRepairLogRefusal =
  | 'conflict'
  | 'not_found'
  | 'not_staff'
  | 'work_closed'
  | 'not_authorized'
  | 'not_started'
  | 'invalid_provider'
  | 'invalid_completed'
export type CreateRepairLogOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: CreateRepairLogRefusal }
export interface RepairLogPort {
  list(
    p: Page & { limit: number },
    f: RepairLogFilters,
    self: string,
    r: WorkshopReach,
  ): Promise<(RepairLog & { mark: string })[]>
  find(id: string, self: string, r: WorkshopReach): Promise<RepairLog | null>
  create(i: {
    value: NewRepairLog
    principal: string
    reach: WorkshopReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<CreateRepairLogOutcome>
}
