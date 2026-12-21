import type { Receipt } from '../../../../shared/receipt'
import type { NewHandover } from '../../domain/rules/handover-create.rules'
import type { CustodyReach } from './custody-read.port'

export type CreateHandoverRefusal =
  | 'conflict'
  | 'not_found'
  | 'stale'
  | 'custody_closed'
  | 'job_not_in_custody'
  | 'wrong_custody_state'
  | 'handover_open'
  | 'invalid_captured'
  | 'invalid_pin'
  | 'invalid_evidence'
  | 'invalid_exception'
export type CreateHandoverOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: CreateHandoverRefusal }
export interface HandoverCreatePort {
  create(i: {
    custody: string
    version: number
    value: NewHandover
    principal: string
    reach: CustodyReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<CreateHandoverOutcome>
}
