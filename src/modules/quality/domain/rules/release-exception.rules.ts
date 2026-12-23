import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export type ReleaseExceptionRecord = {
  id: string
  version: number
  created_at: string
  updated_at: string
  report: string
  findings: string
  owner: string
  accepted?: string
  state: string
}
/** What the owner sees of a disclosure. */
export type ExceptionSummary = { id: string; findings: string; state: string }
export const EXCEPTION_STATES = ['pending', 'accepted', 'declined']
export const EXCEPTION_FILTERS = ['report', 'owner', 'state']
export type ExceptionFilters = Partial<Record<'report' | 'owner' | 'state', string>>
export function exceptionFiltersOf(q: Record<string, unknown>): ExceptionFilters {
  const f: ExceptionFilters = {}
  for (const k of ['report', 'owner'] as const) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  if (q.state !== undefined) {
    if (!EXCEPTION_STATES.includes(q.state as string)) throw new InvalidInput()
    f.state = q.state as string
  }
  return f
}
export const exceptionListing = (f: ExceptionFilters) =>
  'release-exceptions:' + JSON.stringify([f.report, f.owner, f.state])
export type ExceptionResponse = { decision: 'accept' | 'decline' }
export function exceptionResponseOf(body: unknown): ExceptionResponse {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => k !== 'decision')) throw new InvalidInput()
  if (b.decision !== 'accept' && b.decision !== 'decline') throw new InvalidInput()
  return { decision: b.decision }
}
