import type { Page } from '../../../../shared/paging'
import type {
  Handover,
  HandoverFilters,
  HandoverPacket,
  HandoverBrief,
  HandoverSummary,
} from '../../domain/rules/handover.rules'
import type { CustodyReach } from './custody-read.port'

/** Who is reading: staff by scope, or a customer (owner or representative) by the job's request. */
export type HandoverWho = CustodyReach & { customer: boolean }
/** A sealed packet has a digest. A draft has none yet. */
export type SealedOr<T> = { sealed: true; value: T } | { sealed: false }
export interface HandoverReadPort {
  list(
    p: Page & { limit: number },
    f: HandoverFilters,
    self: string,
    w: HandoverWho,
  ): Promise<(Handover & { mark: string })[]>
  /** The job's handovers in its own order, or null when the job is not reachable. */
  forJob(
    job: string,
    p: Page & { limit: number },
    self: string,
    w: HandoverWho,
  ): Promise<(HandoverBrief & { mark: string })[] | null>
  find(id: string, self: string, w: HandoverWho): Promise<Handover | null>
  packet(id: string, self: string, w: HandoverWho): Promise<SealedOr<HandoverPacket> | null>
  summary(id: string, self: string, w: HandoverWho): Promise<SealedOr<HandoverSummary> | null>
}
