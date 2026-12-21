import type { Receipt } from '../../../../shared/receipt'
import { type Page } from '../../../../shared/paging'
import { type JobHold, type JobHoldFilters } from '../../domain/rules/job-hold.rules'

/** Which holds a staff member reaches: all, those their department owns, or those on tasks their department or they hold. */
export type JobHoldReach = { all: boolean; department: boolean; assigned: boolean }
export type JobHoldRefusal = 'conflict' | 'not_found' | 'stale' | 'not_owner' | 'cleared' | 'work_closed'
export type JobHoldOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: JobHoldRefusal }
export interface JobHoldPort {
  list(
    p: Page & { limit: number },
    f: JobHoldFilters,
    self: string,
    r: JobHoldReach,
  ): Promise<(JobHold & { mark: string })[]>
  find(id: string, self: string, r: JobHoldReach): Promise<JobHold | null>
  clear(i: {
    id: string
    evidence: string
    version: number
    principal: string
    reach: JobHoldReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<JobHoldOutcome>
}
