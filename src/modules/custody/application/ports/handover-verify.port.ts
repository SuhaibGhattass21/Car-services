import type { Receipt } from '../../../../shared/receipt'
import type { VerifyHandover } from '../../domain/rules/handover.rules'
import type { CustodyReach } from './custody-read.port'

export type VerifyHandoverRefusal =
  | 'conflict'
  | 'not_found'
  | 'stale'
  | 'not_pending'
  | 'changed_packet'
  | 'invalid_exception'
  | 'location_missing'
  | 'signatures_missing'
  | 'verifier_signed'
  | 'wrong_custody_state'
  | 'release_blocked'
export type VerifyHandoverOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: VerifyHandoverRefusal }
export interface HandoverVerifyPort {
  verify(i: {
    id: string
    version: number
    value: VerifyHandover
    principal: string
    reach: CustodyReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<VerifyHandoverOutcome>
}
