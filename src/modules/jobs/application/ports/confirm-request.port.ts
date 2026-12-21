import type { Receipt } from '../../../../shared/receipt'
import type { RequestReach } from './request.port'

export type ConfirmRequestRefusal = 'conflict' | 'not_found' | 'stale'
export type ConfirmRequestOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | { outcome: ConfirmRequestRefusal }
  | { outcome: 'blocked'; blockers: string[] }
export interface RequestConfirmPort {
  confirm(i: {
    request: string
    version: number
    principal: string
    reach: RequestReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<ConfirmRequestOutcome>
}
