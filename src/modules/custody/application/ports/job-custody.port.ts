import type { Receipt } from '../../../../shared/receipt'
import type { JobCustody } from '../../domain/rules/job-custody.rules'
import type { CustodyReach } from './custody-read.port'

export type JobCustodyRefusal =
  'conflict' | 'not_found' | 'stale' | 'job_closed' | 'custody_exists' | 'vehicle_mismatch'
export type JobCustodyOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: JobCustodyRefusal }
export interface JobCustodyPort {
  attach(i: {
    job: string
    version: number
    value: JobCustody
    principal: string
    reach: CustodyReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<JobCustodyOutcome>
}
