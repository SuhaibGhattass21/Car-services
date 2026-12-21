import type { Receipt } from '../../../../shared/receipt'
import type { NewEmergency } from '../../domain/rules/emergency.rules'

export type CallCenterRefusal = 'conflict' | 'invalid_service' | 'invalid_reference'
export type CallCenterOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: CallCenterRefusal }
export interface CallCenterPort {
  create(i: {
    value: NewEmergency
    id: string
    actor: string
    key: string
    requestHash: string
    correlation: string
  }): Promise<CallCenterOutcome>
}
