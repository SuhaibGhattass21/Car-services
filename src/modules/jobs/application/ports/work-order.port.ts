import type { Receipt } from '../../../../shared/receipt'
import type { NewWorkOrder } from '../../domain/rules/job-work-order.rules'
import type { JobReach } from './job.port'

export type WorkOrderRefusal =
  | 'conflict'
  | 'not_found'
  | 'stale'
  | 'job_not_open'
  | 'invalid_item'
  | 'work_exists'
  | 'invalid_workshop'
  | 'invalid_due'
export type WorkOrderOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: WorkOrderRefusal }
export interface WorkOrderPort {
  create(i: {
    job: string
    version: number
    value: NewWorkOrder
    principal: string
    reach: JobReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<WorkOrderOutcome>
}
