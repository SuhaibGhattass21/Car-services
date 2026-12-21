import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'
import { DIAGNOSIS_STATES, type DiagnosisState } from '../enums/diagnosis-state.enum'

/** A diagnosis as most readers see it. The labor cost is not part of it. */
export type Diagnosis = {
  id: string
  version: number
  created_at: string
  updated_at: string
  work: string
  workshop?: string
  author: string
  form: string
  symptoms: string
  findings: string
  components: string[]
  proposed: string
  severity: string
  eta: string
  notes?: string
  state: DiagnosisState
}
/** What Finance and the technical side may read of the cost, and nothing else. */
export type DiagnosisCost = { id: string; labor: number }
/** What the supervisor reviews. The labor cost is left out on purpose. */
export type TechnicalReview = {
  id: string
  work: string
  findings: string
  components: string[]
  proposed: string
  severity: string
  state: DiagnosisState
}

export const DIAGNOSIS_FILTERS = ['work', 'workshop', 'author', 'form', 'state']
export type DiagnosisFilters = Partial<Record<'work' | 'workshop' | 'author' | 'form' | 'state', string>>
export function diagnosisFiltersOf(q: Record<string, unknown>): DiagnosisFilters {
  const f: DiagnosisFilters = {}
  for (const k of ['work', 'workshop', 'author', 'form'] as const) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  if (q.state !== undefined) {
    if (!(DIAGNOSIS_STATES as readonly string[]).includes(q.state as string)) throw new InvalidInput()
    f.state = q.state as string
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const diagnosisListing = (f: DiagnosisFilters) =>
  'diagnoses:' + JSON.stringify([f.work, f.workshop, f.author, f.form, f.state])

const asObject = (body: unknown, allowed: string[]) => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !allowed.includes(k))) throw new InvalidInput()
  return b
}
const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
const text = (v: unknown, max = 4000) => {
  if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > max) throw new InvalidInput()
  return v.trim()
}
/** EGP minor units: a whole number, not negative, within what the column holds. */
const money = (v: unknown) => {
  if (!Number.isSafeInteger(v) || (v as number) < 0) throw new InvalidInput()
  return v as number
}

export type NewDiagnosis = {
  work: string
  workshop?: string
  form: string
  symptoms: string
  findings: string
  components: string[]
  proposed: string
  labor: number
  severity: string
  eta: string
  notes?: string
}
export function newDiagnosisOf(body: unknown): NewDiagnosis {
  const b = asObject(body, [
    'work',
    'workshop',
    'form',
    'symptoms',
    'findings',
    'components',
    'proposed',
    'labor',
    'severity',
    'eta',
    'notes',
  ])
  if (!Array.isArray(b.components) || b.components.length > 100) throw new InvalidInput()
  const components = b.components.map((c) => text(c, 100))
  if (new Set(components).size !== components.length) throw new InvalidInput()
  if (typeof b.eta !== 'string' || !isInstant(b.eta)) throw new InvalidInput()
  const v: NewDiagnosis = {
    work: id(b.work),
    form: id(b.form),
    symptoms: text(b.symptoms),
    findings: text(b.findings),
    components,
    proposed: text(b.proposed),
    labor: money(b.labor),
    severity: text(b.severity, 100),
    eta: new Date(b.eta).toISOString(),
  }
  if (b.workshop !== undefined) v.workshop = id(b.workshop)
  if (b.notes !== undefined) v.notes = text(b.notes)
  return v
}

export type DiagnosisRevision = {
  form: string
  findings: string
  proposed: string
  labor: number
  reason: string
}
export function diagnosisRevisionOf(body: unknown): DiagnosisRevision {
  const b = asObject(body, ['form', 'findings', 'proposed', 'labor', 'reason'])
  return {
    form: id(b.form),
    findings: text(b.findings),
    proposed: text(b.proposed),
    labor: money(b.labor),
    reason: text(b.reason, 1000),
  }
}

export const DECISIONS = ['validate', 'return', 'reassign'] as const
export type DiagnosisDecision = { decision: (typeof DECISIONS)[number]; reason?: string }
/** Sending a diagnosis back or elsewhere needs a reason; validating does not. */
export function diagnosisDecisionOf(body: unknown): DiagnosisDecision {
  const b = asObject(body, ['decision', 'reason'])
  if (!(DECISIONS as readonly string[]).includes(b.decision as string)) throw new InvalidInput()
  const d: DiagnosisDecision = { decision: b.decision as DiagnosisDecision['decision'] }
  if (b.reason !== undefined) d.reason = text(b.reason, 1000)
  if (d.decision !== 'validate' && d.reason === undefined) throw new InvalidInput()
  return d
}
/** The state each decision leads to. */
export const DECISION_STATE: Record<DiagnosisDecision['decision'], DiagnosisState> = {
  validate: 'validated',
  return: 'returned',
  reassign: 'reassigned',
}
/** A little slack for clocks that disagree. */
export const ETA_SKEW_MS = 60_000
