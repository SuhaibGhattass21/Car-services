import { type Page } from '../../../../shared/paging'
import { type NewStaff, type Staff, type StaffFilters } from '../../domain/rules/staff.rules'
import type { Receipt } from '../../../../shared/receipt'

/** Which staff rows a caller may see: everyone, their own department, or only themselves. */
export type Visible = { all: boolean; department: boolean; own: boolean }
export type StaffOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'duplicate'
        | 'unknown_actor'
        | 'kind_mismatch'
        | 'identity_disabled'
        | 'unknown_department'
        | 'unknown_manager'
        | 'not_found'
        | 'stale'
        | 'invalid_state'
        | 'self_suspend'
    }
export interface StaffDirectory {
  list(
    p: Page & { limit: number },
    f: StaffFilters,
    self: string,
    v: Visible,
  ): Promise<(Staff & { mark: string })[]>
  find(id: string, self: string, v: Visible): Promise<Staff | null>
  create(i: {
    value: NewStaff
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<StaffOutcome>
  suspend(i: {
    id: string
    version: number
    reason: string
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<StaffOutcome>
}
