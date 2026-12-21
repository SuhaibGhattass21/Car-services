import {
  type Evaluation,
  type EvaluationFilters,
  type NewEvaluation,
} from '../../domain/rules/evaluation.rules'
import { type Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'

/** Which evaluations a caller may read: all, their department's, their direct reports', or their own. */
export type Reach = { all: boolean; department: boolean; reports: boolean; own: boolean }
export type EvaluationOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | { outcome: 'conflict' | 'not_your_report' | 'period_open' | 'overlap' }
export interface Evaluations {
  list(
    p: Page & { limit: number },
    f: EvaluationFilters,
    self: string,
    r: Reach,
  ): Promise<(Evaluation & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<Evaluation | null>
  create(i: {
    value: NewEvaluation
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<EvaluationOutcome>
}
