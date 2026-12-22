import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

const WORK_STATES = ['pending', 'authorized', 'in_progress', 'completed', 'cancelled']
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
const evidenceOf = (v: unknown) => {
  if (!Array.isArray(v) || v.length > 20) throw new InvalidInput()
  const ids = v.map(id)
  if (new Set(ids).size !== ids.length) throw new InvalidInput()
  return ids
}

export type WorkAssignment = { workshop: string; reason?: string }
export function workAssignmentOf(body: unknown): WorkAssignment {
  const b = asObject(body, ['workshop', 'reason'])
  const v: WorkAssignment = { workshop: id(b.workshop) }
  if (b.reason !== undefined) v.reason = text(b.reason, 1000)
  return v
}

export type NewFeedback = {
  workshop: string
  findings: string
  recommendations?: string
  evidence?: string[]
}
export function newFeedbackOf(body: unknown): NewFeedback {
  const b = asObject(body, ['workshop', 'findings', 'recommendations', 'evidence'])
  const v: NewFeedback = { workshop: id(b.workshop), findings: text(b.findings) }
  if (b.recommendations !== undefined) v.recommendations = text(b.recommendations)
  if (b.evidence !== undefined) v.evidence = evidenceOf(b.evidence)
  return v
}

export const WORK_EVENTS = ['authorize', 'start', 'complete', 'cancel'] as const
export type WorkEvent = (typeof WORK_EVENTS)[number]
export type WorkTransition = { event: WorkEvent; evidence?: string[]; reason?: string }
/** Stopping work needs a reason; the other events do not. */
export function workTransitionOf(body: unknown): WorkTransition {
  const b = asObject(body, ['event', 'evidence', 'reason'])
  if (!(WORK_EVENTS as readonly string[]).includes(b.event as string)) throw new InvalidInput()
  const v: WorkTransition = { event: b.event as WorkEvent }
  if (b.evidence !== undefined) v.evidence = evidenceOf(b.evidence)
  if (b.reason !== undefined) v.reason = text(b.reason, 1000)
  if (v.event === 'cancel' && v.reason === undefined) throw new InvalidInput()
  return v
}
/** Where each event may start, and where it leads. */
export const WORK_FLOW: Record<WorkEvent, { from: string[]; to: string }> = {
  authorize: { from: ['pending'], to: 'authorized' },
  start: { from: ['authorized'], to: 'in_progress' },
  complete: { from: ['in_progress'], to: 'completed' },
  cancel: { from: ['pending', 'authorized', 'in_progress'], to: 'cancelled' },
}
/** Only these events need a broad grant: they commit the company or stop work for good. */
export const BROAD_EVENTS: WorkEvent[] = ['authorize', 'cancel']

export type Feedback = {
  id: string
  version: number
  created_at: string
  updated_at: string
  work: string
  workshop: string
  author: string
  findings: string
  recommendations?: string
  recorded: string
}
export const FEEDBACK_FILTERS = ['job', 'item', 'workshop', 'correction_of', 'failed_qc', 'state']
export type FeedbackFilters = Partial<
  Record<'job' | 'item' | 'workshop' | 'correction_of' | 'failed_qc' | 'state', string>
>
/** These narrow the work order the feedback belongs to, as the contract lists them. */
export function feedbackFiltersOf(q: Record<string, unknown>): FeedbackFilters {
  const f: FeedbackFilters = {}
  for (const k of ['job', 'item', 'workshop', 'correction_of', 'failed_qc'] as const) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  if (q.state !== undefined) {
    if (!WORK_STATES.includes(q.state as string)) throw new InvalidInput()
    f.state = q.state as string
  }
  return f
}
export const feedbackListing = (work: string, f: FeedbackFilters) =>
  'work-feedback:' +
  JSON.stringify([work, f.job, f.item, f.workshop, f.correction_of, f.failed_qc, f.state])
export const specificationListing = (work: string) => 'work-specification:' + work

export type SpecificationLine = {
  id: string
  work: string
  part?: string
  description: string
  qty: number
  unit: string
  brand?: string
  condition?: string
}
