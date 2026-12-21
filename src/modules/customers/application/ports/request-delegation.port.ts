import type { Receipt } from '../../../../shared/receipt'
import type { RequestDelegation } from '../../domain/rules/request-delegation.rules'

export type RequestDelegationRefusal =
  'conflict' | 'not_found' | 'stale' | 'own_phone' | 'not_open' | 'exists' | 'exceeds'
export type RequestDelegationOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: RequestDelegationRefusal }
export interface RequestDelegationPort {
  delegate(i: {
    request: string
    value: RequestDelegation
    version: number
    id: string
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<RequestDelegationOutcome>
}
