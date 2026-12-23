import type { Page } from '../../../../shared/paging'
import type { QcItemFilters, QcItemRecord } from '../../domain/rules/qc-item.rules'
import type { Reach } from './qc.port'

export interface QcItemPort {
  list(
    p: Page & { limit: number },
    f: QcItemFilters,
    self: string,
    r: Reach,
  ): Promise<(QcItemRecord & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<QcItemRecord | null>
}
