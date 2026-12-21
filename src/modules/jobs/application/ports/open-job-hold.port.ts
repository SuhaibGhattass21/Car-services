import type { Receipt } from '../../../../shared/receipt'
import type { JobReach } from './job.port'

export type OpenHoldRefusal = 'conflict' | 'not_found' | 'job_closed' | 'invalid_work' | 'hold_exists'
export type OpenHoldOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: OpenHoldRefusal }
export interface JobHoldOpenPort {
  open(i: {
    job: string
    value: { reason: string; next_action: string; work?: string }
    principal: string
    reach: JobReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<OpenHoldOutcome>
}
