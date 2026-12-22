import type { Page } from '../../../../shared/paging'
import type { QuoteLineCosts, QuoteLineFilter } from '../../domain/rules/quote-line.rules'
import type { QuoteReach } from './estimate-input.port'

export interface QuoteLinePort {
  list(
    f: QuoteLineFilter,
    p: Page & { limit: number },
    self: string,
    r: QuoteReach,
  ): Promise<(QuoteLineCosts & { mark: string })[]>
  read(id: string, self: string, r: QuoteReach): Promise<QuoteLineCosts | null>
}
