import type { Receipt } from '../../../../shared/receipt'
import type { NewOffer } from '../../domain/rules/offer-create.rules'
import type { RequestReach } from './request.port'

export type CreateOfferRefusal =
  | 'conflict'
  | 'not_found'
  | 'stale'
  | 'wrong_state'
  | 'invalid_policy'
  | 'invalid_charges'
  | 'invalid_deposit'
export type CreateOfferOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: CreateOfferRefusal }
export interface CreateOfferPort {
  create(i: {
    request: string
    version: number
    value: NewOffer
    principal: string
    reach: RequestReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<CreateOfferOutcome>
}
