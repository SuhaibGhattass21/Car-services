import type { Page } from '../../../../shared/paging'
import type { JobWarranty } from '../../domain/rules/job-warranty.rules'

export interface JobWarrantyPort {
  /** The owner's view of a job's coverage; `null` when the job is not theirs. */
  list(
    job: string,
    principal: string,
    p: Page & { limit: number },
  ): Promise<(JobWarranty & { mark: string })[] | null>
}
