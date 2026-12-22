import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export type Movement = {
  id: string
  version: number
  created_at: string
  updated_at: string
  line: string
  work?: string
  kind: 'receive' | 'issue' | 'return' | 'replacement' | 'reverse_issue'
  qty: number
  source: string
  destination: string
  receiver: string
  occurred: string
  reason?: string
  original?: string
}
export const MOVEMENT_FILTERS = ['line', 'work', 'receiver', 'original']
export type MovementFilters = Partial<Record<'line' | 'work' | 'receiver' | 'original', string>>
export function movementFiltersOf(q: Record<string, unknown>): MovementFilters {
  const f: MovementFilters = {}
  for (const k of MOVEMENT_FILTERS as ('line' | 'work' | 'receiver' | 'original')[]) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const movementListing = (f: MovementFilters) =>
  'movements:' + JSON.stringify([f.line, f.work, f.receiver, f.original])
