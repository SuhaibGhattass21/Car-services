import { CUSTODY_STATES } from '../enums/custody-state.enum'
import type { CustodyState } from '../enums/custody-state.enum'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export type Custody = {
  id: string
  version: number
  created_at: string
  updated_at: string
  vehicle: string
  opened: string
  returned?: string
  state: CustodyState
}
export type CustodyFilters = { vehicle?: string; state?: string }
export const CUSTODY_FILTERS = ['vehicle', 'state']
export function custodyFiltersOf(q: Record<string, unknown>): CustodyFilters {
  const f: CustodyFilters = {}
  if (q.vehicle !== undefined) {
    if (typeof q.vehicle !== 'string' || !isUuid(q.vehicle)) throw new InvalidInput()
    f.vehicle = q.vehicle.toLowerCase()
  }
  if (q.state !== undefined) {
    if (!(CUSTODY_STATES as readonly string[]).includes(q.state as string)) throw new InvalidInput()
    f.state = q.state as string
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const custodyListing = (f: CustodyFilters) => 'custodies:' + JSON.stringify([f.vehicle, f.state])
