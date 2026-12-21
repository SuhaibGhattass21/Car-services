import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type { FleetUnit, FleetUnitFilters, NewFleetUnit } from '../../domain/rules/fleet-unit.rules'

export type CreateFleetUnitRefusal = 'conflict' | 'duplicate_plate' | 'invalid_team' | 'invalid_driver'
export type CreateFleetUnitOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: CreateFleetUnitRefusal }
export interface FleetUnitPort {
  list(p: Page & { limit: number }, f: FleetUnitFilters): Promise<(FleetUnit & { mark: string })[]>
  find(id: string): Promise<FleetUnit | null>
  create(i: {
    value: NewFleetUnit
    principal: string
    key: string
    requestHash: string
    correlation: string
  }): Promise<CreateFleetUnitOutcome>
}
