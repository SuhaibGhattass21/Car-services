import type { Receipt } from '../../../../shared/receipt'
import type { RequestDecision } from '../../domain/rules/request-decide.rules'
import type { RequestReach } from './request.port'

export type DecideRequestRefusal = 'conflict' | 'not_found' | 'stale' | 'wrong_state'
export type DecideRequestOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: DecideRequestRefusal }
export interface RequestDecidePort {
  decide(i: {
    request: string
    version: number
    value: RequestDecision
    principal: string
    reach: RequestReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<DecideRequestOutcome>
}
