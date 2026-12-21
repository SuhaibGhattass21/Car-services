import { FIELD_RECOMMENDATIONS, type FieldRecommendation } from '../enums/field-recommendation.enum'
import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'

export type FieldReport = {
  id: string
  version: number
  created_at: string
  updated_at: string
  dispatch: string
  work: string
  author: string
  symptoms: string
  findings: string
  recommendation: FieldRecommendation
  risks?: string
  estimate?: number
  tests?: string
  completed?: string
}
const IDS = ['dispatch', 'work', 'author'] as const
export type FieldReportFilters = { [K in (typeof IDS)[number]]?: string }
export const FIELD_REPORT_FILTERS: string[] = [...IDS]
export function fieldReportFiltersOf(q: Record<string, unknown>): FieldReportFilters {
  const f: FieldReportFilters = {}
  for (const k of IDS)
    if (q[k] !== undefined) {
      if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
      f[k] = (q[k] as string).toLowerCase()
    }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const fieldReportListing = (f: FieldReportFilters) =>
  'field-reports:' + JSON.stringify(IDS.map((k) => f[k]))

export type NewFieldReport = {
  dispatch: string
  work: string
  symptoms: string
  findings: string
  recommendation: FieldRecommendation
  risks?: string
  estimate?: number
  tests?: string
  completed?: string
}
export function newFieldReportOf(body: unknown): NewFieldReport {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  const allowed = [
    'dispatch',
    'work',
    'symptoms',
    'findings',
    'recommendation',
    'risks',
    'estimate',
    'tests',
    'completed',
  ]
  if (Object.keys(b).some((k) => !allowed.includes(k))) throw new InvalidInput()
  const id = (v: unknown) => {
    if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
    return v.toLowerCase()
  }
  const text = (v: unknown) => {
    if (typeof v !== 'string' || v.trim().length < 1 || v.length > 4000) throw new InvalidInput()
    return v.trim()
  }
  if (!(FIELD_RECOMMENDATIONS as readonly string[]).includes(b.recommendation as string))
    throw new InvalidInput()
  const v: NewFieldReport = {
    dispatch: id(b.dispatch),
    work: id(b.work),
    symptoms: text(b.symptoms),
    findings: text(b.findings),
    recommendation: b.recommendation as FieldRecommendation,
  }
  if (b.risks !== undefined) v.risks = text(b.risks)
  if (b.tests !== undefined) v.tests = text(b.tests)
  if (b.estimate !== undefined) {
    if (!Number.isSafeInteger(b.estimate) || (b.estimate as number) < 0) throw new InvalidInput()
    v.estimate = b.estimate as number
  }
  if (b.completed !== undefined) {
    if (typeof b.completed !== 'string' || !isInstant(b.completed)) throw new InvalidInput()
    v.completed = new Date(b.completed).toISOString()
  }
  return v
}

export type TowDecision = { decision: 'approve' | 'reject'; reason: string }
export function towDecisionOf(body: unknown): TowDecision {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => k !== 'decision' && k !== 'reason')) throw new InvalidInput()
  if (b.decision !== 'approve' && b.decision !== 'reject') throw new InvalidInput()
  if (typeof b.reason !== 'string' || b.reason.trim().length < 1 || b.reason.length > 1000)
    throw new InvalidInput()
  return { decision: b.decision, reason: b.reason.trim() }
}
