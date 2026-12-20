import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

export const JOB_STATES = ['confirmed', 'active', 'ready', 'released', 'closed', 'terminated']
export type Job = {
  id: string
  version: number
  created_at: string
  updated_at: string
  ref: string
  request: string
  vehicle: string
  owner?: string
  coordinator: string
  initial_offer?: string
  custody?: string
  state: string
  closed_at?: string
}
const KEYS = ['request', 'vehicle', 'owner', 'coordinator', 'initial_offer', 'custody'] as const
export type JobFilters = Partial<Record<(typeof KEYS)[number], string>> & { state?: string }
export const JOB_FILTERS: string[] = [...KEYS, 'state']
export function jobFiltersOf(q: Record<string, unknown>): JobFilters {
  const f: JobFilters = {}
  for (const k of KEYS)
    if (q[k] !== undefined) {
      if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
      f[k] = (q[k] as string).toLowerCase()
    }
  if (q.state !== undefined) {
    if (typeof q.state !== 'string' || !JOB_STATES.includes(q.state)) throw new InvalidInput()
    f.state = q.state
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const jobListing = (f: JobFilters) =>
  'jobs:' + JSON.stringify(JOB_FILTERS.map((k) => f[k as keyof JobFilters]))
