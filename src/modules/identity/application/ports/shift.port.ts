import { type Page } from '../../../../shared/paging'
import { type NewShift, type ShiftFilters, type ShiftRecord } from '../../domain/rules/shift.rules'
import type { Receipt } from '../../../../shared/receipt'

/** Which shifts a caller may read or schedule: all, their department's, their direct reports', or their own. */
export type Reach = { all: boolean; department: boolean; reports: boolean; own: boolean }
export type ShiftOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'not_found'
        | 'unknown_staff'
        | 'overlap'
        | 'on_leave'
        | 'stale'
        | 'invalid_state'
        | 'outside_window'
    }
export type Write = {
  id: string
  version: number
  key: string
  requestHash: string
  actor: string
  correlation: string
}
export interface Shifts {
  list(
    p: Page & { limit: number },
    f: ShiftFilters,
    self: string,
    r: Reach,
  ): Promise<(ShiftRecord & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<ShiftRecord | null>
  create(i: {
    value: NewShift
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    reach: Reach
    actor: string
    correlation: string
  }): Promise<ShiftOutcome>
  cancel(i: Write & { reason: string; reach: Reach }): Promise<ShiftOutcome>
  checkIn(i: Write & { attendance: string; early: number }): Promise<ShiftOutcome>
}
