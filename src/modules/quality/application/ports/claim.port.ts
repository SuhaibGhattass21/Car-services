import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type {
  ClaimDecision,
  ClaimFilters,
  ClaimRecord,
  ClaimReview,
  NewClaim,
} from '../../domain/rules/claim.rules'
import type { Reach } from './qc.port'

export type ClaimDone = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: string }
type Common = { principal: string; reach: Reach; key: string; requestHash: string; correlation: string }
export interface ClaimPort {
  list(
    p: Page & { limit: number },
    f: ClaimFilters,
    self: string,
    r: Reach,
  ): Promise<(ClaimRecord & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<ClaimRecord | null>
  create(i: Common & { id: string; value: NewClaim }): Promise<ClaimDone>
  review(i: Common & { id: string; version: number; value: ClaimReview }): Promise<ClaimDone>
  decide(i: Common & { id: string; version: number; value: ClaimDecision }): Promise<ClaimDone>
}
