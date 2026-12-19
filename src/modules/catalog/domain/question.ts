import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

export const QUESTION_KINDS = [
  'text',
  'number',
  'choice',
  'boolean',
  'photo',
  'date',
  'location',
] as const
export type QuestionKind = (typeof QUESTION_KINDS)[number]
export type FieldCondition = {
  question_code: string
  operator: 'eq' | 'ne' | 'in' | 'answered'
  values?: string[]
}
export type NewQuestion = {
  template: string
  code: string
  position: number
  label_en: string
  label_ar: string
  kind: QuestionKind
  required: boolean
  options?: string[]
  condition?: FieldCondition
  critical: boolean
}
export type QuestionRecord = NewQuestion & {
  id: string
  version: number
  created_at: string
  updated_at: string
}
export type QuestionFilters = { template?: string }

const only = (v: unknown, keys: string[]) => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new InvalidInput()
  const r = v as Record<string, unknown>
  if (Object.keys(r).some((k) => !keys.includes(k))) throw new InvalidInput()
  return r
}
const text = (v: unknown, max: number) => {
  if (typeof v !== 'string') throw new InvalidInput()
  const t = v.trim()
  if (t.length < 1 || t.length > max) throw new InvalidInput()
  return t
}
const codes = (v: unknown, max: number) => {
  if (!Array.isArray(v) || v.length > max) throw new InvalidInput()
  const out = v.map((x) => text(x, 100))
  if (new Set(out).size !== out.length) throw new InvalidInput()
  return out
}
export function conditionOf(raw: unknown): FieldCondition {
  const c = only(raw, ['question_code', 'operator', 'values'])
  const operator = c.operator
  if (operator !== 'eq' && operator !== 'ne' && operator !== 'in' && operator !== 'answered')
    throw new InvalidInput()
  const out: FieldCondition = { question_code: text(c.question_code, 100), operator }
  if (operator === 'answered') {
    if (c.values !== undefined) throw new InvalidInput()
  } else {
    const values = codes(c.values, 100)
    if (values.length < 1 || (operator !== 'in' && values.length !== 1)) throw new InvalidInput()
    out.values = values
  }
  return out
}
export function questionOf(body: unknown): NewQuestion {
  const b = only(body, [
    'template',
    'code',
    'position',
    'label_en',
    'label_ar',
    'kind',
    'required',
    'options',
    'condition',
    'critical',
  ])
  if (typeof b.template !== 'string' || !isUuid(b.template)) throw new InvalidInput()
  if (
    typeof b.position !== 'number' ||
    !Number.isInteger(b.position) ||
    b.position < 0 ||
    b.position > 100000
  )
    throw new InvalidInput()
  if (!QUESTION_KINDS.includes(b.kind as QuestionKind)) throw new InvalidInput()
  if (typeof b.required !== 'boolean' || typeof b.critical !== 'boolean') throw new InvalidInput()
  const v: NewQuestion = {
    template: b.template.toLowerCase(),
    code: text(b.code, 100),
    position: b.position,
    label_en: text(b.label_en, 500),
    label_ar: text(b.label_ar, 500),
    kind: b.kind as QuestionKind,
    required: b.required,
    critical: b.critical,
  }
  // Only a choice has options, and a choice must have at least two.
  if (v.kind === 'choice') {
    if (b.options === undefined) throw new InvalidInput()
    v.options = codes(b.options, 200)
    if (v.options.length < 2) throw new InvalidInput()
  } else if (b.options !== undefined) throw new InvalidInput()
  if (b.condition !== undefined) v.condition = conditionOf(b.condition)
  return v
}
export function questionFiltersOf(q: Record<string, unknown>): QuestionFilters {
  const f: QuestionFilters = {}
  if (q.template !== undefined) {
    if (typeof q.template !== 'string' || !isUuid(q.template)) throw new InvalidInput()
    f.template = q.template.toLowerCase()
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const questionListing = (f: QuestionFilters) => 'questions-admin:' + JSON.stringify([f.template])
