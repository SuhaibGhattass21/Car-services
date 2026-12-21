import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

/** How old a reading may be and still count as live. The real threshold is still open (OP-15). */
export const STALE_AFTER_SECONDS = 300

export type Freshness = 'live' | 'stale' | 'unavailable'

/** The last reliable reading of one unit, labelled so nobody mistakes an old point for a live one. */
export type FleetPoint = {
  subject: string
  status: Freshness
  lat?: number
  lon?: number
  captured?: string
}
export const FLEET_MAP_FILTERS = ['district']
export type FleetMapFilter = { district?: string }
export const fleetMapListing = (f: FleetMapFilter) => `fleet:map:${f.district ?? ''}`

export function fleetMapFilterOf(q: Record<string, unknown>): FleetMapFilter {
  if (q.district === undefined) return {}
  if (typeof q.district !== 'string' || !isUuid(q.district)) throw new InvalidInput('district')
  return { district: q.district }
}
