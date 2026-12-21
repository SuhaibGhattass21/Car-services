import type { Receipt } from '../../../../shared/receipt'
import type { NewLinked } from '../../domain/rules/job-linked.rules'
import type { JobReach } from './job.port'

export type LinkedRefusal =
  'conflict' | 'not_found' | 'job_closed' | 'invalid_service' | 'duplicate_service'
export type LinkedOutcome = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: LinkedRefusal }
export interface LinkedRequestPort {
  create(i: {
    job: string
    id: string
    value: NewLinked
    principal: string
    reach: JobReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<LinkedOutcome>
}
