import {
  type Delegation,
  type DelegationFilters,
  type NewDelegation,
} from '../../domain/rules/delegation.rules'
import { type Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'

/** Which delegations a caller may read: all, their department's, or those they give or hold. */
export type Reach = { all: boolean; department: boolean; own: boolean }
export type DelegationOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'unknown_department'
        | 'unknown_manager'
        | 'manager_elsewhere'
        | 'unknown_delegate'
        | 'overlap'
    }
export interface Delegations {
  list(
    p: Page & { limit: number },
    f: DelegationFilters,
    self: string,
    r: Reach,
  ): Promise<(Delegation & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<Delegation | null>
  create(i: {
    value: NewDelegation
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<DelegationOutcome>
}
