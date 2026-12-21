import { type Page } from '../../../../shared/paging'
import { type Job, type JobFilters } from '../../domain/rules/job.rules'

/** Which jobs a staff member reaches: all, those they coordinate, or those on tasks their department or they hold. */
export type JobReach = { all: boolean; department: boolean; assigned: boolean }
export interface JobPort {
  list(
    p: Page & { limit: number },
    f: JobFilters,
    self: string,
    r: JobReach,
  ): Promise<(Job & { mark: string })[]>
  find(id: string, self: string, r: JobReach): Promise<Job | null>
}
