import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export type Compatibility = {
  id: string
  version: number
  created_at: string
  updated_at: string
  provider: string
  make: string
  model?: string
  category?: string
  specification?: string
}
const IDS = ['provider', 'make', 'model', 'category'] as const
export const COMPATIBILITY_FILTERS = [...IDS]
export type CompatibilityFilters = Partial<Record<(typeof IDS)[number], string>>
export function compatibilityFiltersOf(q: Record<string, unknown>): CompatibilityFilters {
  const f: CompatibilityFilters = {}
  for (const k of IDS) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const compatibilityListing = (f: CompatibilityFilters) =>
  'compatibilities:' + JSON.stringify([f.provider, f.make, f.model, f.category])

export type NewCompatibility = {
  provider: string
  make: string
  model?: string
  category?: string
  specification?: string
}
export function newCompatibilityOf(body: unknown): NewCompatibility {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => ![...IDS, 'specification'].includes(k))) throw new InvalidInput()
  const id = (v: unknown) => {
    if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
    return v.toLowerCase()
  }
  const v: NewCompatibility = { provider: id(b.provider), make: id(b.make) }
  if (b.model !== undefined) v.model = id(b.model)
  if (b.category !== undefined) v.category = id(b.category)
  if (b.specification !== undefined) {
    if (
      typeof b.specification !== 'string' ||
      b.specification.trim().length < 1 ||
      b.specification.trim().length > 2000
    )
      throw new InvalidInput()
    v.specification = b.specification.trim()
  }
  return v
}
