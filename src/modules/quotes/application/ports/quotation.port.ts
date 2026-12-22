import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type { QuotationFilter, QuotationRecord, StaffAction } from '../../domain/rules/quotation.rules'
import type { QuoteReach } from './estimate-input.port'

export type Publication = { id: string; job: string; revision: number; state: string; expires: string }
export type CustomerView = Pick<
  QuotationRecord,
  | 'id'
  | 'ref'
  | 'job'
  | 'revision'
  | 'kind'
  | 'expires'
  | 'terms'
  | 'currency'
  | 'total'
  | 'deposit'
  | 'digest'
  | 'state'
> & { lines: Record<string, unknown>[]; evidence: string[] }
export type ActOutcome = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: string }
type Ctx = { key: string; requestHash: string; correlation: string; principal: string }
export interface QuotationPort {
  list(
    f: QuotationFilter,
    p: Page & { limit: number },
    self: string,
    r: QuoteReach,
  ): Promise<(QuotationRecord & { mark: string })[]>
  read(id: string, self: string, r: QuoteReach): Promise<QuotationRecord | null>
  publication(id: string, self: string, r: QuoteReach): Promise<Publication | null>
  customerView(id: string, principal: string): Promise<CustomerView | null>
  act(
    i: Ctx & { id: string; version?: number; action: StaffAction; reach: QuoteReach },
  ): Promise<ActOutcome>
  accept(
    i: Ctx & {
      id: string
      revision: number
      digest: string
      challenge: string
      matches: (id: string, stored: string) => boolean
    },
  ): Promise<ActOutcome>
  decline(i: Ctx & { id: string; revision: number; reason?: string }): Promise<ActOutcome>
}
