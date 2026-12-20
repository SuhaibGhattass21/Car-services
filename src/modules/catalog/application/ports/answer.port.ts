import { type Page } from '../../../../shared/paging'
import { type Answer, type AnswerFilters } from '../../domain/rules/answer.rules'

/**
 * Which answers a caller may read. AnswerPort belong to a submission, so reach follows the submission:
 * all of them, those tied to their department's work, those tied to work assigned to them, or their own.
 */
export type Reach = { all: boolean; department: boolean; assigned: boolean; own: boolean }
export interface AnswerPort {
  list(
    p: Page & { limit: number },
    f: AnswerFilters,
    self: string,
    r: Reach,
  ): Promise<(Answer & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<Answer | null>
}
