import type { Page } from '../../../../shared/paging'
import type {
  PositionItem,
  PositionRange,
  Tracking,
  TrackingFilters,
} from '../../domain/rules/tracking.rules'
import type { CustodyReach } from './custody-read.port'

export interface TrackingReadPort {
  list(
    p: Page & { limit: number },
    f: TrackingFilters,
    self: string,
    r: CustodyReach,
  ): Promise<(Tracking & { mark: string })[]>
  find(id: string, self: string, r: CustodyReach): Promise<Tracking | null>
  /** The readings of one tracking inside a window, or null when the tracking is not reachable. */
  positions(
    id: string,
    range: PositionRange,
    p: Page & { limit: number },
    self: string,
    r: CustodyReach,
  ): Promise<(PositionItem & { mark: string })[] | null>
}
