import { type Page } from '../../../../shared/paging'

export type MyJob = { id: string; ref: string; vehicle: string; closed_at?: string }
export const MY_JOBS_LISTING = 'my-jobs'
export interface MyJobPort {
  list(p: Page & { limit: number }, principal: string): Promise<(MyJob & { mark: string })[]>
}
