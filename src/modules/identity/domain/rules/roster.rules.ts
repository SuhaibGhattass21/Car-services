import { InvalidInput } from '../../../../shared/errors'
import { isInstant } from '../../../../shared/paging'

export type Window = { starts: string; ends: string }
export type Shift = {
  id: string
  starts: string
  ends: string
  state: 'planned' | 'active' | 'completed' | 'cancelled'
}
const MAX_DAYS = 366
/** The required window of a roster read. Shifts that overlap it are returned. */
export function windowOf(q: Record<string, unknown>): Window {
  if (typeof q.starts !== 'string' || typeof q.ends !== 'string') throw new InvalidInput()
  if (!isInstant(q.starts) || !isInstant(q.ends)) throw new InvalidInput()
  const starts = new Date(q.starts).toISOString(),
    ends = new Date(q.ends).toISOString()
  if (ends <= starts || Date.parse(ends) - Date.parse(starts) > MAX_DAYS * 86400000)
    throw new InvalidInput()
  return { starts, ends }
}
/** Cursors are bound to the window of the listing they came from. */
export const rosterListing = (w: Window) => 'me-roster:' + JSON.stringify([w.starts, w.ends])
