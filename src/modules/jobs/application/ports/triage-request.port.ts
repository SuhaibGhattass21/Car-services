import type { Receipt } from '../../../../shared/receipt'
import type { RequestTriage } from '../../domain/rules/request-triage.rules'
import type { RequestReach } from './request.port'

export type TriageRequestRefusal = 'conflict' | 'not_found' | 'stale' | 'wrong_state' | 'no_triage'
export type TriageRequestOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: TriageRequestRefusal }
export interface RequestTriagePort {
  record(i: {
    request: string
    version: number
    value: RequestTriage
    principal: string
    reach: RequestReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<TriageRequestOutcome>
}
