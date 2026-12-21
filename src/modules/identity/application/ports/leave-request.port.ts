import { type Leave, type LeaveFilters, type NewLeave } from '../../domain/rules/leave.rules'
import { type Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'

/** Which requests a caller may read: all, their department's, their direct reports', or their own. */
export type Reach = { all: boolean; department: boolean; reports: boolean; own: boolean }
export type LeaveOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'not_found'
        | 'not_yours'
        | 'unknown_staff'
        | 'overlap'
        | 'stale'
        | 'invalid_state'
        | 'self_review'
    }
export type Write = {
  id: string
  version: number
  key: string
  requestHash: string
  actor: string
  correlation: string
}
export interface LeaveBook {
  list(
    p: Page & { limit: number },
    f: LeaveFilters,
    self: string,
    r: Reach,
  ): Promise<(Leave & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<Leave | null>
  create(i: {
    value: NewLeave
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    onBehalf: boolean
    actor: string
    correlation: string
  }): Promise<LeaveOutcome>
  decide(i: Write & { decision: 'approve' | 'reject'; reason?: string }): Promise<LeaveOutcome>
  withdraw(i: Write & { reason: string }): Promise<LeaveOutcome>
}
