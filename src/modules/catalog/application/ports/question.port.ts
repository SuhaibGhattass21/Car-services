import type { Receipt } from '../../../../shared/receipt'
import { type Page } from '../../../../shared/paging'
import {
  type QuestionRecord,
  type QuestionFilters,
  type NewQuestion,
} from '../../domain/rules/question.rules'

export type QuestionOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'unknown_template'
        | 'wrong_kind'
        | 'not_draft'
        | 'duplicate_code'
        | 'duplicate_position'
        | 'bad_condition'
    }
export interface QuestionPort {
  list(p: Page & { limit: number }, f: QuestionFilters): Promise<(QuestionRecord & { mark: string })[]>
  find(id: string): Promise<QuestionRecord | null>
  create(i: {
    value: NewQuestion
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<QuestionOutcome>
}
