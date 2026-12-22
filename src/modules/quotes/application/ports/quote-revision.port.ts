import type { Page } from '../../../../shared/paging'
import type { QuoteRevision } from '../../domain/rules/quote-revision.rules'
import type { QuoteReach } from './estimate-input.port'

export interface QuoteRevisionPort {
  /** The job's quotation revisions, or null when the job is not reachable. */
  list(
    job: string,
    p: Page & { limit: number },
    self: string,
    r: QuoteReach,
  ): Promise<(QuoteRevision & { mark: string })[] | null>
}
