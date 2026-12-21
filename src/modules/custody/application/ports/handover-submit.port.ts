import type { Receipt } from '../../../../shared/receipt'
import type { SubmitHandover } from '../../domain/rules/handover.rules'
import type { CustodyReach } from './custody-read.port'

export type SubmitHandoverRefusal =
  | 'conflict'
  | 'not_found'
  | 'stale'
  | 'not_draft'
  | 'stale_pin'
  | 'incomplete_checklist'
  | 'location_required'
  | 'evidence_required'
  | 'invalid_evidence'
  | 'invalid_exception'
export type SubmitHandoverOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: SubmitHandoverRefusal }
export interface HandoverSubmitPort {
  submit(i: {
    id: string
    version: number
    value: SubmitHandover
    principal: string
    reach: CustodyReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<SubmitHandoverOutcome>
}
