import type { Receipt } from '../../../../shared/receipt'
import { type Page } from '../../../../shared/paging'
import { type Approval, type ApprovalFilters, type NewVote } from '../../domain/rules/approval.rules'

export type ApprovalReach = { all: boolean; department: boolean; own: boolean; related: boolean }
export type ApprovalOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'unknown_target'
        | 'stale_revision'
        | 'no_capacity'
        | 'two_capacities'
        | 'capacity_not_allowed'
        | 'own_work'
        | 'already_voted'
    }
export interface ApprovalPort {
  list(
    p: Page & { limit: number },
    f: ApprovalFilters,
    self: string,
    r: ApprovalReach,
  ): Promise<(Approval & { mark: string })[]>
  find(id: string, self: string, r: ApprovalReach): Promise<Approval | null>
  vote(i: {
    value: NewVote
    id: string
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<ApprovalOutcome>
}
