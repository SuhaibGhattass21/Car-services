import type { Receipt } from '../../../../shared/receipt'
import type { LegTransition } from '../../domain/rules/leg.rules'
import type { CustodyReach } from './custody-read.port'

export type TransitionLegRefusal =
  | 'conflict'
  | 'not_found'
  | 'stale'
  | 'event_not_allowed'
  | 'wrong_state'
  | 'custody_closed'
  | 'fees_not_accepted'
  | 'handover_required'
  | 'invalid_handover'
  | 'handover_not_verified'
  | 'handover_not_sealed'
  | 'location_required'
  | 'receipt_not_verified'
export type TransitionLegOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: TransitionLegRefusal }
export interface LegTransitionPort {
  transition(i: {
    leg: string
    version: number
    value: LegTransition
    principal: string
    reach: CustodyReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<TransitionLegOutcome>
}
