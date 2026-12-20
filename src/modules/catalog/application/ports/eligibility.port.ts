import type { Receipt } from '../../../../shared/receipt'
import { type Page } from '../../../../shared/paging'
import {
  type Eligibility,
  type EligibilityFilters,
  type NewEligibility,
} from '../../domain/rules/eligibility.rules'

export type EligibilityOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'unknown_service'
        | 'unknown_make'
        | 'unknown_model'
        | 'model_of_other_make'
        | 'overlap'
    }
export interface EligibilityPort {
  list(p: Page & { limit: number }, f: EligibilityFilters): Promise<(Eligibility & { mark: string })[]>
  find(id: string): Promise<Eligibility | null>
  create(i: {
    value: NewEligibility
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<EligibilityOutcome>
}
