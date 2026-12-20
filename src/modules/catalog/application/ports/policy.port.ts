import type { Receipt } from '../../../../shared/receipt'
import { type Page } from '../../../../shared/paging'
import { type NewPolicy, type PolicyFilters, type PolicyRecord } from '../../domain/rules/policy.rules'

export type PolicyOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome: 'conflict' | 'not_found' | 'stale' | 'invalid_state' | 'duplicate' | 'no_definition'
    }
export interface PolicyPort {
  list(p: Page & { limit: number }, f: PolicyFilters): Promise<(PolicyRecord & { mark: string })[]>
  find(id: string): Promise<PolicyRecord | null>
  create(i: {
    value: NewPolicy
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<PolicyOutcome>
  decide(i: {
    action: 'approve' | 'retire'
    id: string
    version: number
    reason: string
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<PolicyOutcome>
}
