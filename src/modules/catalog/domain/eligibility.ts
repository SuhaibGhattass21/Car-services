import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

export type NewEligibility = {
  service: string
  make: string
  model?: string
  from_year?: number
  to_year?: number
}
export type Eligibility = NewEligibility & {
  id: string
  version: number
  created_at: string
  updated_at: string
}
export type EligibilityFilters = { service?: string; make?: string; model?: string }

export const MIN_YEAR = 1900
export const MAX_YEAR = 2100
const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
const year = (v: unknown) => {
  if (v === undefined) return undefined
  if (typeof v !== 'number' || !Number.isInteger(v) || v < MIN_YEAR || v > MAX_YEAR)
    throw new InvalidInput()
  return v
}
export function eligibilityOf(body: unknown): NewEligibility {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['service', 'make', 'model', 'from_year', 'to_year'].includes(k)))
    throw new InvalidInput()
  const from = year(b.from_year),
    to = year(b.to_year)
  if (from !== undefined && to !== undefined && to < from) throw new InvalidInput()
  const v: NewEligibility = { service: id(b.service), make: id(b.make) }
  if (b.model !== undefined) v.model = id(b.model)
  if (from !== undefined) v.from_year = from
  if (to !== undefined) v.to_year = to
  return v
}
export function eligibilityFiltersOf(q: Record<string, unknown>): EligibilityFilters {
  const f: EligibilityFilters = {}
  for (const k of ['service', 'make', 'model'] as const) if (q[k] !== undefined) f[k] = id(q[k])
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const eligibilityListing = (f: EligibilityFilters) =>
  'eligibilities:' + JSON.stringify([f.service, f.make, f.model])
