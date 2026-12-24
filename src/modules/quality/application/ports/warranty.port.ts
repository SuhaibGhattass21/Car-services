import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type { NewWarranty, Warranty, WarrantyFilters } from '../../domain/rules/warranty.rules'
import type { Reach } from './qc.port'

export type WarrantyDone = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: string }
export interface WarrantyPort {
  list(
    p: Page & { limit: number },
    f: WarrantyFilters,
    self: string,
    r: Reach,
  ): Promise<(Warranty & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<Warranty | null>
  create(i: {
    principal: string
    reach: Reach
    key: string
    requestHash: string
    correlation: string
    id: string
    value: NewWarranty
  }): Promise<WarrantyDone>
}
