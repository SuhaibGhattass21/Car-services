import type { Receipt } from '../../../../shared/receipt'
import type { Reclassification } from '../../domain/rules/job-reclassify.rules'
import type { JobReach } from './job.port'

export type ReclassifyRefusal =
  | 'conflict'
  | 'not_found'
  | 'job_closed'
  | 'invalid_item'
  | 'invalid_service'
  | 'same_service'
  | 'duplicate_service'
  | 'work_started'
  | 'quote_locked'
export type ReclassifyOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: ReclassifyRefusal }
export interface ReclassifyPort {
  reclassify(i: {
    job: string
    value: Reclassification
    principal: string
    reach: JobReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<ReclassifyOutcome>
}
