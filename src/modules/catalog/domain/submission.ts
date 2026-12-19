import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

export type Submission = {
  id: string
  version: number
  created_at: string
  updated_at: string
  template: string
  request?: string
  work?: string
  handover?: string
  author?: string
  captured: string
}
export const SUBMISSION_FILTERS = ['template', 'request', 'work', 'handover', 'author'] as const
export type SubmissionFilters = Partial<Record<(typeof SUBMISSION_FILTERS)[number], string>>

export function submissionFiltersOf(q: Record<string, unknown>): SubmissionFilters {
  const f: SubmissionFilters = {}
  for (const k of SUBMISSION_FILTERS) {
    const v = q[k]
    if (v === undefined) continue
    if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
    f[k] = v.toLowerCase()
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const submissionListing = (f: SubmissionFilters) =>
  'submissions:' + JSON.stringify(SUBMISSION_FILTERS.map((k) => f[k]))
