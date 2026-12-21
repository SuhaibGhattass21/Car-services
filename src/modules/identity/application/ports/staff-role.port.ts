import { type Page } from '../../../../shared/paging'
import { type NewStaffRole, type StaffRole } from '../../domain/rules/staff-role.rules'
import type { Receipt } from '../../../../shared/receipt'

export type StaffRoleOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'unknown_staff'
        | 'staff_not_eligible'
        | 'unknown_role'
        | 'inactive_role'
        | 'department_mismatch'
        | 'self_assignment'
        | 'overlap'
    }
export type StaffRoleFilter = Page & { staff?: string; role?: string }
export interface StaffRoles {
  list(p: StaffRoleFilter): Promise<(StaffRole & { mark: string })[]>
  find(id: string): Promise<StaffRole | null>
  create(i: {
    value: NewStaffRole
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<StaffRoleOutcome>
}
