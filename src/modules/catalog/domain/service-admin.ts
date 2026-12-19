import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

export const METHODS = ['roadside', 'onsite', 'pickup', 'dropoff', 'tow'] as const
export type NewService = {
  code: string
  revision: number
  category: string
  name_en: string
  name_ar: string
  description_en: string
  description_ar: string
  priority: 'emergency' | 'scheduled' | 'either'
  methods: string[]
  price_mode: 'fixed' | 'range' | 'review'
  low?: number
  high?: number
  minutes?: number
  workflow: string
  intake: string
  diagnosis?: string
  qc: string
  pricing: string
}
export type ServiceRecord = NewService & {
  id: string
  version: number
  created_at: string
  updated_at: string
  active: boolean
}
export const SERVICE_REFS = ['category', 'workflow', 'intake', 'diagnosis', 'qc', 'pricing'] as const
export type ServiceFilters = Partial<Record<(typeof SERVICE_REFS)[number], string>>

const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
const text = (v: unknown, max: number) => {
  if (typeof v !== 'string') throw new InvalidInput()
  const t = v.trim()
  if (t.length < 1 || t.length > max) throw new InvalidInput()
  return t
}
const minor = (v: unknown) => {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) throw new InvalidInput()
  return v
}
const KEYS = [
  'code',
  'revision',
  'category',
  'name_en',
  'name_ar',
  'description_en',
  'description_ar',
  'priority',
  'methods',
  'price_mode',
  'low',
  'high',
  'minutes',
  'workflow',
  'intake',
  'diagnosis',
  'qc',
  'pricing',
]
export function serviceOf(body: unknown): NewService {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !KEYS.includes(k))) throw new InvalidInput()
  if (
    typeof b.revision !== 'number' ||
    !Number.isInteger(b.revision) ||
    b.revision < 0 ||
    b.revision > 2147483647
  )
    throw new InvalidInput()
  if (b.priority !== 'emergency' && b.priority !== 'scheduled' && b.priority !== 'either')
    throw new InvalidInput()
  if (b.price_mode !== 'fixed' && b.price_mode !== 'range' && b.price_mode !== 'review')
    throw new InvalidInput()
  if (!Array.isArray(b.methods) || b.methods.length < 1 || b.methods.length > METHODS.length)
    throw new InvalidInput()
  const methods = b.methods.map((m) => {
    if (typeof m !== 'string' || !(METHODS as readonly string[]).includes(m)) throw new InvalidInput()
    return m
  })
  if (new Set(methods).size !== methods.length) throw new InvalidInput()
  const v: NewService = {
    code: text(b.code, 100),
    revision: b.revision,
    category: id(b.category),
    name_en: text(b.name_en, 200),
    name_ar: text(b.name_ar, 200),
    description_en: text(b.description_en, 2000),
    description_ar: text(b.description_ar, 2000),
    priority: b.priority,
    methods,
    price_mode: b.price_mode,
    workflow: id(b.workflow),
    intake: id(b.intake),
    qc: id(b.qc),
    pricing: id(b.pricing),
  }
  // A fixed price is one amount. A range has both ends. A price under review shows none.
  if (b.low !== undefined) v.low = minor(b.low)
  if (b.high !== undefined) v.high = minor(b.high)
  if (v.price_mode === 'fixed' && (v.low === undefined || v.high !== undefined)) throw new InvalidInput()
  if (v.price_mode === 'range' && (v.low === undefined || v.high === undefined || v.high < v.low))
    throw new InvalidInput()
  if (v.price_mode === 'review' && (v.low !== undefined || v.high !== undefined))
    throw new InvalidInput()
  if (b.minutes !== undefined) {
    if (
      typeof b.minutes !== 'number' ||
      !Number.isInteger(b.minutes) ||
      b.minutes < 0 ||
      b.minutes > 100000
    )
      throw new InvalidInput()
    v.minutes = b.minutes
  }
  if (b.diagnosis !== undefined) v.diagnosis = id(b.diagnosis)
  return v
}
export function reasonOf(body: unknown): { reason: string } {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => k !== 'reason')) throw new InvalidInput()
  return { reason: text(b.reason, 500) }
}
export function serviceFiltersOf(q: Record<string, unknown>): ServiceFilters {
  const f: ServiceFilters = {}
  for (const k of SERVICE_REFS) if (q[k] !== undefined) f[k] = id(q[k])
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const serviceListing = (f: ServiceFilters) =>
  'services-admin:' + JSON.stringify(SERVICE_REFS.map((k) => f[k]))
