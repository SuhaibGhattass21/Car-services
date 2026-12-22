import type { Page } from '../../../../shared/paging'
import type {
  Feedback,
  FeedbackFilters,
  SpecificationLine,
} from '../../domain/rules/work-order-action.rules'
import type { WorkshopReach } from './diagnosis-read.port'

/** Reads about one work order the caller reaches. `null` means it is not found or not reachable. */
export interface WorkOrderInsightPort {
  feedback(
    work: string,
    p: Page & { limit: number },
    f: FeedbackFilters,
    self: string,
    r: WorkshopReach,
  ): Promise<(Feedback & { mark: string })[] | null>
  specification(
    work: string,
    p: Page & { limit: number },
    self: string,
    r: WorkshopReach,
  ): Promise<{ state: string; lines: (SpecificationLine & { mark: string })[] } | null>
}
