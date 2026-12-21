import type { GrantRule, NewGrantRule } from '../../domain/rules/grant-rule.rules'
import { type Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'

export type GrantOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | { outcome: 'conflict' | 'duplicate' | 'unknown_role' }
export interface GrantRules {
  list(p: Page & { role?: string }): Promise<(GrantRule & { mark: string })[]>
  find(id: string): Promise<GrantRule | null>
  create(i: {
    value: NewGrantRule
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<GrantOutcome>
}
