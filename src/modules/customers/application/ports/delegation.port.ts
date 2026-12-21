import type { Receipt } from '../../../../shared/receipt'
import type { Preauthorization } from '../../domain/rules/delegation.rules'

export type DelegationRefusal =
  'conflict' | 'not_found' | 'stale' | 'own_phone' | 'exists' | 'limit' | 'revoked'
export type PrepareOutcome =
  { outcome: 'done' | 'replay'; receipt: { authorization: string } } | { outcome: DelegationRefusal }
export type RevokeOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: DelegationRefusal }
export interface DelegationPort {
  prepare(i: {
    value: Preauthorization
    id: string
    key: string
    requestHash: string
    actor: string
  }): Promise<PrepareOutcome>
  revoke(i: {
    id: string
    version: number
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<RevokeOutcome>
}
