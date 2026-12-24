import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

/** An invitation after a completed job. The answer is voluntary and given once, by the job's owner. */
export type Survey = {
  id: string
  version: number
  created_at: string
  updated_at: string
  job: string
  invited: string
  score?: number
  comments?: string
  responded?: string
}
export const SURVEY_FILTERS = ['job']
export type SurveyFilters = Partial<Record<'job', string>>
export function surveyFiltersOf(q: Record<string, unknown>): SurveyFilters {
  const f: SurveyFilters = {}
  if (q.job !== undefined) {
    if (typeof q.job !== 'string' || !isUuid(q.job)) throw new InvalidInput()
    f.job = q.job.toLowerCase()
  }
  return f
}
export const surveyListing = (f: SurveyFilters) => 'surveys:' + JSON.stringify([f.job])
export type SurveyResponse = { score: number; comments?: string }
/** The customer rates the service from 1 (lowest) to 5 (highest). */
export const SCORE_MIN = 1
export const SCORE_MAX = 5
export function surveyResponseOf(body: unknown): SurveyResponse {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['score', 'comments'].includes(k))) throw new InvalidInput()
  if (
    typeof b.score !== 'number' ||
    !Number.isInteger(b.score) ||
    b.score < SCORE_MIN ||
    b.score > SCORE_MAX
  )
    throw new InvalidInput()
  const v: SurveyResponse = { score: b.score }
  if (b.comments !== undefined) {
    if (typeof b.comments !== 'string' || b.comments.trim().length < 1 || b.comments.length > 4000)
      throw new InvalidInput()
    v.comments = b.comments.trim()
  }
  return v
}
