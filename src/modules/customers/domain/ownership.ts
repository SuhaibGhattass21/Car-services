import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

export type Ownership = {
  id: string
  version: number
  created_at: string
  updated_at: string
  customer: string
  vehicle: string
  starts: string
  ends?: string
  declaration: string
  verified_by?: string
  consent?: string
}
export type OwnershipFilters = {
  customer?: string
  vehicle?: string
  verified_by?: string
  consent?: string
}
const KEYS = ['customer', 'vehicle', 'verified_by', 'consent'] as const
export function ownershipFiltersOf(q: Record<string, unknown>): OwnershipFilters {
  const f: OwnershipFilters = {}
  for (const k of KEYS)
    if (q[k] !== undefined) {
      if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
      f[k] = (q[k] as string).toLowerCase()
    }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const ownershipListing = (f: OwnershipFilters) =>
  'ownerships:' + JSON.stringify(KEYS.map((k) => f[k]))
export const OWNERSHIP_FILTERS: string[] = [...KEYS]
