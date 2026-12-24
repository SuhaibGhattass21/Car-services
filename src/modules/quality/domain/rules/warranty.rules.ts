import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'

/** Documented coverage a provider gives for one covered line. The company gives none of its own. */
export type Warranty = {
  id: string
  version: number
  created_at: string
  updated_at: string
  line: string
  provider: string
  terms: string
  starts?: string
  ends?: string
  start_event: string
  exclusions?: string
  evidence?: string
}
export const WARRANTY_FILTERS = ['line', 'provider', 'evidence']
export type WarrantyFilters = Partial<Record<'line' | 'provider' | 'evidence', string>>
export function warrantyFiltersOf(q: Record<string, unknown>): WarrantyFilters {
  const f: WarrantyFilters = {}
  for (const k of WARRANTY_FILTERS as (keyof WarrantyFilters)[]) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  return f
}
export const warrantyListing = (f: WarrantyFilters) =>
  'warranties:' + JSON.stringify([f.line, f.provider, f.evidence])

const text = (v: unknown, max: number) => {
  if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > max) throw new InvalidInput()
  return v.trim()
}
const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
const instant = (v: unknown) => {
  if (typeof v !== 'string' || !isInstant(v)) throw new InvalidInput()
  return new Date(v).toISOString()
}
export type NewWarranty = {
  line: string
  provider: string
  terms: string
  starts?: string
  ends?: string
  start_event: string
  exclusions?: string
  evidence?: string
}
export function newWarrantyOf(body: unknown): NewWarranty {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  const allowed = [
    'line',
    'provider',
    'terms',
    'starts',
    'ends',
    'start_event',
    'exclusions',
    'evidence',
  ]
  if (Object.keys(b).some((k) => !allowed.includes(k))) throw new InvalidInput()
  const v: NewWarranty = {
    line: id(b.line),
    provider: id(b.provider),
    terms: text(b.terms, 4000),
    start_event: text(b.start_event, 200),
  }
  if (b.starts !== undefined) v.starts = instant(b.starts)
  if (b.ends !== undefined) v.ends = instant(b.ends)
  if (v.starts && v.ends && Date.parse(v.ends) <= Date.parse(v.starts)) throw new InvalidInput()
  if (b.exclusions !== undefined) v.exclusions = text(b.exclusions, 4000)
  if (b.evidence !== undefined) v.evidence = id(b.evidence)
  return v
}
