import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export type Triage = {
  id: string
  version: number
  created_at: string
  updated_at: string
  request: string
  starts: string
  smoke: string
  leak: string
  hot: string
  fuel_smell: string
  road_hazard: string
  preference: string
  notes?: string
  verification: string
  verifier?: string
  verified_at?: string
}
export type TriageFilters = { request?: string; verifier?: string }
const KEYS = ['request', 'verifier'] as const
export const TRIAGE_FILTERS: string[] = [...KEYS]
export function triageFiltersOf(q: Record<string, unknown>): TriageFilters {
  const f: TriageFilters = {}
  for (const k of KEYS)
    if (q[k] !== undefined) {
      if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
      f[k] = (q[k] as string).toLowerCase()
    }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const triageListing = (f: TriageFilters) => 'triages:' + JSON.stringify(KEYS.map((k) => f[k]))
