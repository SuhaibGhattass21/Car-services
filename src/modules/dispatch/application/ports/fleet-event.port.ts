import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type { FleetEvent, FleetEventFilters, NewFleetEvent } from '../../domain/rules/fleet-event.rules'

export type CreateFleetEventRefusal =
  'conflict' | 'invalid_unit' | 'invalid_occurred' | 'invalid_expense' | 'meter_inconsistent'
export type CreateFleetEventOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: CreateFleetEventRefusal }
export interface FleetEventPort {
  list(p: Page & { limit: number }, f: FleetEventFilters): Promise<(FleetEvent & { mark: string })[]>
  find(id: string): Promise<FleetEvent | null>
  create(i: {
    value: NewFleetEvent
    principal: string
    key: string
    requestHash: string
    correlation: string
  }): Promise<CreateFleetEventOutcome>
}
