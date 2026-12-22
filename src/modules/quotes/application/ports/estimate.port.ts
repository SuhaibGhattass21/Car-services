import type { Page } from '../../../../shared/paging'
import type { Estimate } from '../../domain/rules/estimate.rules'
import type { QuoteReach } from './estimate-input.port'

export interface EstimatePort {
  /** The job's validated estimates, or null when the job is not reachable. */
  list(
    job: string,
    p: Page & { limit: number },
    self: string,
    r: QuoteReach,
  ): Promise<(Estimate & { mark: string })[] | null>
}
