import type { Page } from '../../../../shared/paging'
import type { Signature, SignatureFilters } from '../../domain/rules/signature.rules'
import type { CustodyReach } from './custody-read.port'

export interface SignatureReadPort {
  list(
    p: Page & { limit: number },
    f: SignatureFilters,
    self: string,
    r: CustodyReach,
  ): Promise<(Signature & { mark: string })[]>
  find(id: string, self: string, r: CustodyReach): Promise<Signature | null>
}
