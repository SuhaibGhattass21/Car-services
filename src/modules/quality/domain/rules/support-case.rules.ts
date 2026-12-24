import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export const SUPPORT_KINDS = [
  'complaint',
  'incident',
  'deletion',
  'ownership',
  'dispute',
  'callback',
  'warranty',
  'other',
]
export const SUPPORT_STATES = ['open', 'review', 'resolved', 'closed']
export type SupportCase = {
  id: string
  version: number
  created_at: string
  updated_at: string
  ref: string
  customer?: string
  job?: string
  vehicle?: string
  handover?: string
  kind: string
  summary: string
  priority: boolean
  opened: string
  owner?: string
  resolution?: string
  state: string
}
/** What the owner is told: never the internal resolution, notes or assessment. */
export type CustomerCaseView = {
  id: string
  ref: string
  opened: string
  kind: string
  state: string
  message?: string
}
export const CASE_FILTERS = ['customer', 'job', 'vehicle', 'handover', 'owner', 'state']
export type CaseFilters = Partial<
  Record<'customer' | 'job' | 'vehicle' | 'handover' | 'owner' | 'state', string>
>
export function caseFiltersOf(q: Record<string, unknown>): CaseFilters {
  const f: CaseFilters = {}
  for (const k of ['customer', 'job', 'vehicle', 'handover', 'owner'] as const) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  if (q.state !== undefined) {
    if (!SUPPORT_STATES.includes(q.state as string)) throw new InvalidInput()
    f.state = q.state as string
  }
  return f
}
export const caseListing = (f: CaseFilters) =>
  'support-cases:' + JSON.stringify([f.customer, f.job, f.vehicle, f.handover, f.owner, f.state])

const obj = (body: unknown, allowed: string[]) => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !allowed.includes(k))) throw new InvalidInput()
  return b
}
const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
const text = (v: unknown, max = 2000) => {
  if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > max) throw new InvalidInput()
  return v.trim()
}
export type NewCase = {
  kind: string
  job?: string
  customer?: string
  vehicle?: string
  handover?: string
  summary: string
  evidence: string[]
}
export function newCaseOf(body: unknown): NewCase {
  const b = obj(body, ['kind', 'job', 'customer', 'vehicle', 'handover', 'summary', 'evidence'])
  if (typeof b.kind !== 'string' || !SUPPORT_KINDS.includes(b.kind)) throw new InvalidInput()
  const v: NewCase = { kind: b.kind, summary: text(b.summary), evidence: [] }
  for (const k of ['job', 'customer', 'vehicle', 'handover'] as const)
    if (b[k] !== undefined) v[k] = id(b[k])
  if (b.evidence !== undefined) {
    if (!Array.isArray(b.evidence) || b.evidence.length > 10) throw new InvalidInput()
    v.evidence = b.evidence.map(id)
    if (new Set(v.evidence).size !== v.evidence.length) throw new InvalidInput()
  }
  return v
}
export type CaseAssessment = { original_job: string; recurring: boolean; notes: string }
export function caseAssessOf(body: unknown): CaseAssessment {
  const b = obj(body, ['original_job', 'recurring', 'notes'])
  if (typeof b.recurring !== 'boolean') throw new InvalidInput()
  return { original_job: id(b.original_job), recurring: b.recurring, notes: text(b.notes) }
}
export const caseResolveOf = (body: unknown) => ({
  resolution: text(obj(body, ['resolution']).resolution),
})
export const caseCloseOf = (body: unknown) => ({ outcome: text(obj(body, ['outcome']).outcome) })
