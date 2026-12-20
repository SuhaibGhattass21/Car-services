import { InvalidInput } from '../../../shared/errors'
import { isInstant, isUuid } from '../../../shared/paging'

export const CATEGORIES = ['onboarding', 'training', 'certificate', 'qualification'] as const
export const TRAINING_STATES = ['assigned', 'completed', 'verified', 'expired'] as const
export type Category = (typeof CATEGORIES)[number]
export type TrainingState = (typeof TRAINING_STATES)[number]
export type NewTraining = {
  staff: string
  category: Category
  skill: string
  trainer?: string
  completed?: string
  expires?: string
  proof?: string
}
export type Training = Omit<NewTraining, 'completed' | 'expires'> & {
  id: string
  version: number
  created_at: string
  updated_at: string
  completed?: string
  expires?: string
  verifier?: string
  state: TrainingState
}
export type TrainingFilters = {
  staff?: string
  proof?: string
  verifier?: string
  state?: TrainingState
}

const only = (body: unknown, keys: string[]) => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !keys.includes(k))) throw new InvalidInput()
  return b
}
const text = (v: unknown, max: number, required: boolean) => {
  if (v === undefined && !required) return undefined
  const t = typeof v === 'string' ? v.trim() : ''
  if (t.length < 1 || t.length > max) throw new InvalidInput()
  return t
}
const uuid = (v: unknown, required: boolean) => {
  if (v === undefined && !required) return undefined
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
const instant = (v: unknown, required: boolean) => {
  if (v === undefined && !required) return undefined
  if (typeof v !== 'string' || !isInstant(v)) throw new InvalidInput()
  return new Date(v).toISOString()
}
const put = <T extends object>(o: T, k: string, v: unknown) => (v === undefined ? o : { ...o, [k]: v })

export function trainingOf(body: unknown): NewTraining {
  const b = only(body, ['staff', 'category', 'skill', 'trainer', 'completed', 'expires', 'proof'])
  if (!CATEGORIES.includes(b.category as Category)) throw new InvalidInput()
  const completed = instant(b.completed, false),
    expires = instant(b.expires, false)
  if (completed && expires && expires <= completed) throw new InvalidInput()
  let v: NewTraining = {
    staff: uuid(b.staff, true) as string,
    category: b.category as Category,
    skill: text(b.skill, 120, true) as string,
  }
  v = put(v, 'trainer', text(b.trainer, 120, false)) as NewTraining
  v = put(v, 'completed', completed) as NewTraining
  v = put(v, 'expires', expires) as NewTraining
  v = put(v, 'proof', uuid(b.proof, false)) as NewTraining
  return v
}
export function completionOf(body: unknown): { completed: string; proof?: string } {
  const b = only(body, ['proof', 'completed'])
  const proof = uuid(b.proof, false)
  return { completed: instant(b.completed, true) as string, ...(proof ? { proof } : {}) }
}
export function trainingFiltersOf(q: Record<string, unknown>): TrainingFilters {
  const f: TrainingFilters = {}
  for (const k of ['staff', 'proof', 'verifier'] as const) {
    const v = q[k]
    if (v === undefined) continue
    if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
    f[k] = v.toLowerCase()
  }
  if (q.state !== undefined) {
    if (!TRAINING_STATES.includes(q.state as TrainingState)) throw new InvalidInput()
    f.state = q.state as TrainingState
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const trainingListing = (f: TrainingFilters) =>
  'trainings:' + JSON.stringify([f.staff, f.proof, f.verifier, f.state])
