import type { Receipt } from '../../../../shared/receipt'
import type { JobReach } from './job.port'

export type ReopenRefusal =
  | 'conflict'
  | 'not_found'
  | 'not_closed'
  | 'exception_missing'
  | 'exception_mismatch'
  | 'exception_not_applied'
  | 'exception_used'
  | 'stale_revision'
export type ReopenOutcome = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: ReopenRefusal }
export interface JobReopenPort {
  reopen(i: {
    job: string
    exception: string
    principal: string
    reach: JobReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<ReopenOutcome>
}
