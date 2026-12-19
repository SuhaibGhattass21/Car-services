import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

export const TEMPLATE_KINDS = ['intake', 'condition', 'diagnosis', 'qc', 'workflow'] as const
export const TEMPLATE_STATES = ['draft', 'published', 'retired'] as const
export type TemplateKind = (typeof TEMPLATE_KINDS)[number]
export type TemplateState = (typeof TEMPLATE_STATES)[number]
export type WorkflowStep = {
  code: string
  department: string
  predecessors: string[]
  approvals: string[]
  parallel: boolean
}
export type TemplateRules = {
  steps?: WorkflowStep[]
  condition_form?: string
  minimum_photos?: number
  method?: 'remote' | 'physical'
  instructions_ar?: string
  instructions_en?: string
}
export type NewTemplate = { kind: TemplateKind; code: string; revision: number; rules: TemplateRules }
export type TemplateRecord = NewTemplate & {
  id: string
  version: number
  created_at: string
  updated_at: string
  state: TemplateState
}
export type TemplateFilters = { state?: TemplateState }

/** Which parts of the rules each kind of template may carry. */
const ALLOWED: Record<TemplateKind, string[]> = {
  workflow: ['steps', 'instructions_ar', 'instructions_en'],
  intake: ['instructions_ar', 'instructions_en'],
  condition: ['minimum_photos', 'instructions_ar', 'instructions_en'],
  diagnosis: ['condition_form', 'minimum_photos', 'instructions_ar', 'instructions_en'],
  qc: ['condition_form', 'minimum_photos', 'method', 'instructions_ar', 'instructions_en'],
}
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
const codes = (v: unknown) => {
  if (!Array.isArray(v) || v.length > 100) throw new InvalidInput()
  const out = v.map((x) => text(x, 100))
  if (new Set(out).size !== out.length) throw new InvalidInput()
  return out
}
export function stepsOf(raw: unknown): WorkflowStep[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 100) throw new InvalidInput()
  const steps = raw.map((x): WorkflowStep => {
    const s = only(x, ['code', 'department', 'predecessors', 'approvals', 'parallel'])
    if (typeof s.department !== 'string' || !isUuid(s.department) || typeof s.parallel !== 'boolean')
      throw new InvalidInput()
    return {
      code: text(s.code, 100),
      department: s.department.toLowerCase(),
      predecessors: codes(s.predecessors),
      approvals: codes(s.approvals),
      parallel: s.parallel,
    }
  })
  const names = new Set(steps.map((s) => s.code))
  if (names.size !== steps.length) throw new InvalidInput()
  for (const s of steps)
    if (s.predecessors.some((p) => !names.has(p) || p === s.code)) throw new InvalidInput()
  // The order of steps must be possible: no step may wait, directly or not, on itself.
  const left = new Map(steps.map((s) => [s.code, new Set(s.predecessors)]))
  for (;;) {
    const ready = [...left].filter(([, p]) => p.size === 0).map(([c]) => c)
    if (ready.length === 0) break
    for (const c of ready) left.delete(c)
    for (const p of left.values()) for (const c of ready) p.delete(c)
  }
  if (left.size > 0) throw new InvalidInput()
  return steps
}
export function templateOf(body: unknown): NewTemplate {
  const b = only(body, ['kind', 'code', 'revision', 'rules'])
  if (!TEMPLATE_KINDS.includes(b.kind as TemplateKind)) throw new InvalidInput()
  const kind = b.kind as TemplateKind
  if (
    typeof b.revision !== 'number' ||
    !Number.isInteger(b.revision) ||
    b.revision < 0 ||
    b.revision > 2147483647
  )
    throw new InvalidInput()
  const r = only(b.rules, ALLOWED[kind])
  const rules: TemplateRules = {}
  if (r.steps !== undefined) rules.steps = stepsOf(r.steps)
  if (r.condition_form !== undefined) {
    if (typeof r.condition_form !== 'string' || !isUuid(r.condition_form)) throw new InvalidInput()
    rules.condition_form = r.condition_form.toLowerCase()
  }
  if (r.minimum_photos !== undefined) {
    if (
      typeof r.minimum_photos !== 'number' ||
      !Number.isInteger(r.minimum_photos) ||
      r.minimum_photos < 0 ||
      r.minimum_photos > 100
    )
      throw new InvalidInput()
    rules.minimum_photos = r.minimum_photos
  }
  if (r.method !== undefined) {
    if (r.method !== 'remote' && r.method !== 'physical') throw new InvalidInput()
    rules.method = r.method
  }
  if (r.instructions_ar !== undefined) rules.instructions_ar = text(r.instructions_ar, 4000)
  if (r.instructions_en !== undefined) rules.instructions_en = text(r.instructions_en, 4000)
  return { kind, code: text(b.code, 100), revision: b.revision, rules }
}
export function reasonOf(body: unknown): { reason: string } {
  return { reason: text(only(body, ['reason']).reason, 500) }
}
export function templateFiltersOf(q: Record<string, unknown>): TemplateFilters {
  const f: TemplateFilters = {}
  if (q.state !== undefined) {
    if (!TEMPLATE_STATES.includes(q.state as TemplateState)) throw new InvalidInput()
    f.state = q.state as TemplateState
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const templateListing = (f: TemplateFilters) => 'templates:' + JSON.stringify([f.state])
export const fieldListing = (template: string) => 'template-fields:' + template
