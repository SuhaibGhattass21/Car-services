import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

export type AnswerStatus = 'answered' | 'unknown' | 'na'
export type Answer = {
  id: string
  version: number
  created_at: string
  updated_at: string
  submission: string
  question: string
  status: AnswerStatus
  value?: unknown
  note?: string
}
export type AnswerFilters = { submission?: string; question?: string }

export function answerFiltersOf(q: Record<string, unknown>): AnswerFilters {
  const f: AnswerFilters = {}
  for (const k of ['submission', 'question'] as const) {
    const v = q[k]
    if (v === undefined) continue
    if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
    f[k] = v.toLowerCase()
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const answerListing = (f: AnswerFilters) =>
  'answers:' + JSON.stringify([f.submission, f.question])
