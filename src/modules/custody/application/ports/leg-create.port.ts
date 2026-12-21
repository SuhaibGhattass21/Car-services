import type { Receipt } from '../../../../shared/receipt'
import type { NewLeg } from '../../domain/rules/leg.rules'
import type { CustodyReach } from './custody-read.port'

export type CreateLegRefusal =
  | 'conflict'
  | 'not_found'
  | 'job_not_in_custody'
  | 'custody_closed'
  | 'invalid_dispatch'
  | 'invalid_offer'
export type CreateLegOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: CreateLegRefusal }
export interface LegCreatePort {
  create(i: {
    value: NewLeg
    principal: string
    reach: CustodyReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<CreateLegOutcome>
}
