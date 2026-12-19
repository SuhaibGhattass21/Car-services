import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

export type Transition = {
  id: string
  version: number
  created_at: string
  updated_at: string
  target_type: string
  target: string
  previous?: string
  current: string
  reason?: string
  actor?: string
  occurred: string
  correlation: string
  /** Seconds since the previous change of the same record. Absent for its first change. */
  elapsed_seconds?: number
}
export type TransitionFilters = { actor?: string }

export function transitionFiltersOf(q: Record<string, unknown>): TransitionFilters {
  const f: TransitionFilters = {}
  if (q.actor !== undefined) {
    if (typeof q.actor !== 'string' || !isUuid(q.actor)) throw new InvalidInput()
    f.actor = q.actor.toLowerCase()
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const transitionListing = (f: TransitionFilters) => 'transitions:' + JSON.stringify([f.actor])
