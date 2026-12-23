import type { Receipt } from '../../../../shared/receipt'
import type { Reach } from './qc.port'

export type JobReleaseOutcome = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: string }
export interface JobReleasePort {
  release(i: {
    id: string
    version: number
    principal: string
    reach: Reach
    key: string
    requestHash: string
    correlation: string
  }): Promise<JobReleaseOutcome>
}
