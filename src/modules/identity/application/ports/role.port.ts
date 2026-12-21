import type { Receipt, Outcome } from '../../../../shared/receipt'
import type { NewRole, Role } from '../../domain/rules/role.rules'
import { type Page } from '../../../../shared/paging'

export interface Roles {
  list(p: Page & { department?: string }): Promise<(Role & { mark: string })[]>
  find(id: string): Promise<Role | null>
  create(i: {
    value: NewRole
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<Outcome>
  replaceGrants(i: {
    role: string
    version: number
    grants: string[]
    reason: string
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<Outcome>
}
