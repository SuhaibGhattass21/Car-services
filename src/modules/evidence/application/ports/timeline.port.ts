import type { Page } from '../../../../shared/paging'
import type { TimelineEntry } from '../../domain/rules/timeline.rules'

export interface TimelinePort {
  /** Published milestones of a job the caller owns or is currently authorized for; `null` otherwise. */
  list(
    job: string,
    principal: string,
    p: Page & { limit: number },
  ): Promise<(TimelineEntry & { mark: string })[] | null>
}
