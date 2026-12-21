import type { Receipt } from '../../../../shared/receipt'
import { type Page } from '../../../../shared/paging'
import {
  type FeeOffer,
  type FeeOfferFilters,
  type OfferSummary,
  type Review,
} from '../../domain/rules/fee-offer.rules'

export type FeeOfferReach = { all: boolean; department: boolean; assigned: boolean }
/** Who is acting on an offer: a registered customer, or a guest holding a request-only capability. */
export type Party = { principal: string } | { guest: string }
export type FeeOfferRefusal =
  | 'conflict'
  | 'not_found'
  | 'stale'
  | 'invalid_state'
  | 'request_closed'
  | 'stale_revision'
  | 'self_approval'
  | 'invalid_charges'
  | 'invalid_deposit'
  | 'account_required'
  | 'code_required'
  | 'invalid_code'
export type FeeOfferOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: FeeOfferRefusal }
export type Ctx = { key: string; correlation: string }
export type Base = { id: string; key: string; requestHash: string; correlation: string }
export interface FeeOfferPort {
  list(
    p: Page & { limit: number },
    f: FeeOfferFilters,
    self: string,
    r: FeeOfferReach,
  ): Promise<(FeeOffer & { mark: string })[]>
  find(id: string, self: string, r: FeeOfferReach): Promise<FeeOffer | null>
  summary(id: string, who: Party): Promise<OfferSummary | null>
  review(
    i: Base & { value: Review; version: number; principal: string; reach: FeeOfferReach },
  ): Promise<FeeOfferOutcome>
  publish(
    i: Base & { version: number; principal: string; reach: FeeOfferReach },
  ): Promise<FeeOfferOutcome>
  accept(
    i: Base & {
      who: Party
      revision: number
      challenge?: string
      matches: (id: string, stored: string) => boolean
    },
  ): Promise<FeeOfferOutcome>
  decline(i: Base & { who: Party; revision: number; reason?: string }): Promise<FeeOfferOutcome>
}
