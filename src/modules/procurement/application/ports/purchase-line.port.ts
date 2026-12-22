import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type {
  Balance,
  NewMovement,
  PurchaseLine,
  PurchaseLineFilters,
} from '../../domain/rules/purchase-line.rules'
import type { Reach } from './purchase.port'

export type PostMovementOutcome = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: string }
export interface PurchaseLinePort {
  list(
    p: Page & { limit: number },
    f: PurchaseLineFilters,
    self: string,
    r: Reach,
  ): Promise<(PurchaseLine & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<PurchaseLine | null>
  balance(id: string, self: string, r: Reach): Promise<Balance | null>
  post(i: {
    id: string
    value: NewMovement
    principal: string
    reach: Reach
    key: string
    requestHash: string
    correlation: string
  }): Promise<PostMovementOutcome>
}
