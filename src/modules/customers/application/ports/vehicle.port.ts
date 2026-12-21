import type { Receipt } from '../../../../shared/receipt'
import { type Page } from '../../../../shared/paging'
import {
  type NewVehicle,
  type Transfer,
  type Vehicle,
  type VehicleFilters,
  type VehiclePatch,
} from '../../domain/rules/vehicle.rules'

export type VehicleReceipt = Receipt & { related?: string[] }
/** Which vehicles a staff member reaches: all, or those on tasks their department or they hold. */
export type VehicleReach = { all: boolean; department: boolean; assigned: boolean }
export type VehicleRefusal =
  | 'conflict'
  | 'not_found'
  | 'stale'
  | 'review'
  | 'invalid_reference'
  | 'unknown_customer'
  | 'customer_required'
  | 'restricted'
  | 'mileage_decrease'
  | 'no_change'
  | 'no_owner'
  | 'same_owner'
  | 'bad_date'
  | 'bad_consent'
  | 'bad_jobs'
  | 'no_staff'
export type VehicleOutcome =
  { outcome: 'done' | 'replay'; receipt: VehicleReceipt } | { outcome: VehicleRefusal }
export type HistoryItem = { id: string; ref: string; state: string; closed_at?: string }
export type Technical = { id: string; notes?: string; mileage?: number; vin?: string }
export interface VehiclePort {
  list(
    p: Page & { limit: number },
    f: VehicleFilters,
    self: string,
    r: VehicleReach,
  ): Promise<(Vehicle & { mark: string })[]>
  find(id: string, self: string, r: VehicleReach): Promise<Vehicle | null>
  register(i: {
    value: NewVehicle
    id: string
    key: string
    requestHash: string
    actor: string
    byCustomer: boolean
    correlation: string
  }): Promise<VehicleOutcome>
  patch(i: {
    id: string
    value: VehiclePatch
    version: number
    key: string
    requestHash: string
    actor: string
    byCustomer: boolean
    reach: VehicleReach
    correlation: string
  }): Promise<VehicleOutcome>
  history(
    id: string,
    p: Page & { limit: number },
    self: string,
  ): Promise<(HistoryItem & { mark: string })[] | null>
  technical(id: string, self: string): Promise<Technical | null>
  transfer(i: {
    id: string
    value: Transfer
    version: number
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<VehicleOutcome>
}
