import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'
import { isDay } from './staff.rules'

export type NewEvaluation = { staff: string; starts: string; ends: string; comments: string }
export type Evaluation = NewEvaluation & {
  id: string
  version: number
  created_at: string
  updated_at: string
  reviewer: string
  task_count: number
}
export type EvaluationFilters = { staff?: string; reviewer?: string }

const MAX_DAYS = 366
export function evaluationOf(body: unknown): NewEvaluation {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['staff', 'starts', 'ends', 'comments'].includes(k)))
    throw new InvalidInput()
  if (typeof b.staff !== 'string' || !isUuid(b.staff)) throw new InvalidInput()
  if (!isDay(b.starts) || !isDay(b.ends) || b.ends < b.starts) throw new InvalidInput()
  const days = (Date.parse(b.ends) - Date.parse(b.starts)) / 86400000 + 1
  if (days > MAX_DAYS) throw new InvalidInput()
  const comments = typeof b.comments === 'string' ? b.comments.trim() : ''
  if (comments.length < 1 || comments.length > 2000) throw new InvalidInput()
  return { staff: b.staff.toLowerCase(), starts: b.starts, ends: b.ends, comments }
}
export function evaluationFiltersOf(q: Record<string, unknown>): EvaluationFilters {
  const f: EvaluationFilters = {}
  for (const k of ['staff', 'reviewer'] as const) {
    const v = q[k]
    if (v === undefined) continue
    if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
    f[k] = v.toLowerCase()
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const evaluationListing = (f: EvaluationFilters) =>
  'evaluations:' + JSON.stringify([f.staff, f.reviewer])
