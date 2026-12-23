import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export type QcReportRecord = {
  id: string
  version: number
  created_at: string
  updated_at: string
  work: string
  form: string
  method: string
  reviewer: string
  findings: string
  critical: boolean
  result: string
  decided?: string
}
export const QC_REPORT_FILTERS = ['work', 'form', 'reviewer']
export type QcReportFilters = Partial<Record<'work' | 'form' | 'reviewer', string>>
export function qcReportFiltersOf(q: Record<string, unknown>): QcReportFilters {
  const f: QcReportFilters = {}
  for (const k of QC_REPORT_FILTERS as ('work' | 'form' | 'reviewer')[]) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  return f
}
export const qcReportListing = (f: QcReportFilters) =>
  'qc-reports:' + JSON.stringify([f.work, f.form, f.reviewer])

const obj = (body: unknown, allowed: string[]) => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !allowed.includes(k))) throw new InvalidInput()
  return b
}
export const QC_RESULTS = ['pass', 'fail', 'conditional'] as const
export type QcDecision = { result: (typeof QC_RESULTS)[number] }
export function qcDecisionOf(body: unknown): QcDecision {
  const b = obj(body, ['result'])
  if (!(QC_RESULTS as readonly string[]).includes(b.result as string)) throw new InvalidInput()
  return { result: b.result as QcDecision['result'] }
}
export type QcDisclosure = { findings: string }
export function qcDisclosureOf(body: unknown): QcDisclosure {
  const b = obj(body, ['findings'])
  if (typeof b.findings !== 'string' || b.findings.trim().length < 1 || b.findings.trim().length > 4000)
    throw new InvalidInput()
  return { findings: b.findings.trim() }
}
/** Routing takes no body. */
export function emptyBody(body: unknown) {
  if (body === undefined) return
  obj(body, [])
}
export type Routed = { corrective_work: string; task: string }
/**
 * A decision must agree with the lines: a failed critical line can only fail the report,
 * and any failed line keeps it from passing outright.
 */
export function decisionAllowed(result: string, items: { result: string; critical: boolean }[]) {
  const failed = items.filter((i) => i.result === 'fail')
  if (failed.some((i) => i.critical) && result !== 'fail') return 'critical_failure'
  if (failed.length > 0 && result === 'pass') return 'failed_items'
  return null
}
