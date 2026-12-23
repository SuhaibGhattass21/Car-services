import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type {
  Delivery,
  DeliveryFilters,
  DeliveryOutcome,
  NewDelivery,
} from '../../domain/rules/delivery.rules'
import type { Reach } from './qc.port'

export type DeliveryDone = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: string }
type Common = { principal: string; reach: Reach; key: string; requestHash: string; correlation: string }
export interface DeliveryPort {
  list(
    p: Page & { limit: number },
    f: DeliveryFilters,
    self: string,
    r: Reach,
  ): Promise<(Delivery & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<Delivery | null>
  create(i: Common & { value: NewDelivery }): Promise<DeliveryDone>
  outcome(i: Common & { id: string; version: number; value: DeliveryOutcome }): Promise<DeliveryDone>
}
