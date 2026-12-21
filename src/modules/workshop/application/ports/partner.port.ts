import type { Page } from '../../../../shared/paging'
import type { PartnerAvailability, PartnerFilters } from '../../domain/rules/partner.rules'

export interface PartnerPort {
  list(
    p: Page & { limit: number },
    f: PartnerFilters,
  ): Promise<(PartnerAvailability & { mark: string })[]>
}
