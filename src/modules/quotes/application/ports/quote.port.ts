import type { Receipt } from '../../../../shared/receipt'
import type { NewQuote } from '../../domain/rules/quote.rules'
import type { QuoteReach } from './estimate-input.port'

export type CreateQuoteOutcome = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: string }
export interface QuotePort {
  create(i: {
    job: string
    version: number
    value: NewQuote
    principal: string
    reach: QuoteReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<CreateQuoteOutcome>
}
