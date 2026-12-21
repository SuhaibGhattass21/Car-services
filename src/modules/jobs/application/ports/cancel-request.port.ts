import type { Receipt } from '../../../../shared/receipt'
import type { Cancellation } from '../../domain/rules/request-cancel.rules'
import type { RequestReach } from './request.port'

export type CancelRequestRefusal = 'conflict' | 'not_found' | 'stale' | 'request_closed' | 'job_exists'
export type CancelRequestOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: CancelRequestRefusal }
export interface RequestCancelPort {
  cancel(i: {
    request: string
    version: number
    value: Cancellation
    principal: string
    byCustomer: boolean
    reach: RequestReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<CancelRequestOutcome>
}
