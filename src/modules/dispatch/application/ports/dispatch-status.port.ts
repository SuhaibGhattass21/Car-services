import type { Receipt } from '../../../../shared/receipt'
import type { DispatchStatusChange } from '../../domain/rules/dispatch.rules'
import type { JobReach } from './dispatch-create.port'

export type DispatchStatusRefusal =
  'conflict' | 'not_found' | 'stale' | 'invalid_transition' | 'invalid_capture' | 'crew_cannot_cancel'
export type DispatchStatusOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: DispatchStatusRefusal }
export interface DispatchStatusPort {
  change(i: {
    id: string
    version: number
    value: DispatchStatusChange
    principal: string
    reach: JobReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<DispatchStatusOutcome>
}
