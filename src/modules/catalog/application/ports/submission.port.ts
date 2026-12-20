import { type Page } from '../../../../shared/paging'
import type { Reach } from './answer.port'
import { type Submission, type SubmissionFilters } from '../../domain/rules/submission.rules'

export interface SubmissionPort {
  list(
    p: Page & { limit: number },
    f: SubmissionFilters,
    self: string,
    r: Reach,
  ): Promise<(Submission & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<Submission | null>
}
