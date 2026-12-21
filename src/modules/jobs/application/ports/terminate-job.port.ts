import type { Receipt } from '../../../../shared/receipt'
import type { Termination } from '../../domain/rules/job-terminate.rules'
import type { JobReach } from './job.port'

export type TerminateRefusal = 'conflict' | 'not_found' | 'stale' | 'not_terminable'
export type TerminateOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: TerminateRefusal }
export interface JobTerminationPort {
  terminate(i: {
    id: string
    version: number
    value: Termination
    principal: string
    reach: JobReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<TerminateOutcome>
}
