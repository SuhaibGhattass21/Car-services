import type { Page } from '../../../../shared/paging'
import type { SourcingOffer } from '../../domain/rules/sourcing.rules'
import type { WorkshopReach } from './diagnosis-read.port'

export interface JobSourcingPort {
  /** The offers for the job's part requests, or null when the job is not reachable. */
  offers(
    job: string,
    p: Page & { limit: number },
    self: string,
    r: WorkshopReach,
  ): Promise<(SourcingOffer & { mark: string })[] | null>
}
