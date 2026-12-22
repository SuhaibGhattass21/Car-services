import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type { NewOffer, OfferFilters, SupplierOffer } from '../../domain/rules/supplier-offer.rules'
import type { Reach } from './purchase.port'

export type CreateOfferOutcome = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: string }
export interface SupplierOfferPort {
  list(
    p: Page & { limit: number },
    f: OfferFilters,
    self: string,
    r: Reach,
  ): Promise<(SupplierOffer & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<SupplierOffer | null>
  create(i: {
    value: NewOffer
    principal: string
    reach: Reach
    key: string
    requestHash: string
    correlation: string
  }): Promise<CreateOfferOutcome>
}
