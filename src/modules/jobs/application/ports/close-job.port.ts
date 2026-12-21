import type { Receipt } from '../../../../shared/receipt'
import type { JobReach } from './job.port'

export type JobCloseRefusal =
  | 'conflict'
  | 'not_found'
  | 'stale'
  | 'not_released'
  | 'open_work'
  | 'qc_pending'
  | 'open_hold'
  | 'open_balance'
  | 'custody_open'
export type JobCloseOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: JobCloseRefusal }
export interface JobClosurePort {
  close(i: {
    id: string
    version: number
    principal: string
    reach: JobReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<JobCloseOutcome>
}
