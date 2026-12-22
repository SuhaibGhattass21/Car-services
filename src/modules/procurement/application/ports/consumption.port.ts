import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type {
  Consumption,
  ConsumptionFilters,
  NewConsumption,
} from '../../domain/rules/consumption.rules'
import type { Reach } from './purchase.port'

export type CreateConsumptionRefusal =
  'conflict' | 'not_found' | 'not_staff' | 'work_closed' | 'invalid_movement' | 'movement_exceeded'
export type CreateConsumptionOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: CreateConsumptionRefusal }
export interface ConsumptionPort {
  list(
    p: Page & { limit: number },
    f: ConsumptionFilters,
    self: string,
    r: Reach,
  ): Promise<(Consumption & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<Consumption | null>
  create(i: {
    value: NewConsumption
    principal: string
    reach: Reach
    key: string
    requestHash: string
    correlation: string
  }): Promise<CreateConsumptionOutcome>
}
