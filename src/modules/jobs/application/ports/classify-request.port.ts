import type { Receipt } from '../../../../shared/receipt'
import type { Classification } from '../../domain/rules/request-classify.rules'
import type { RequestReach } from './request.port'

export type ClassifyRequestRefusal =
  | 'conflict'
  | 'not_found'
  | 'stale'
  | 'wrong_state'
  | 'invalid_district'
  | 'invalid_service'
  | 'services_missing'
  | 'no_reviewer'
export type ClassifyRequestOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: ClassifyRequestRefusal }
export interface RequestClassifyPort {
  classify(i: {
    request: string
    version: number
    value: Classification
    principal: string
    reach: RequestReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<ClassifyRequestOutcome>
}
