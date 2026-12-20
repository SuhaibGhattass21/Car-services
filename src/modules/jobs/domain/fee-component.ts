import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

export type FeeComponent = {
  id: string
  version: number
  created_at: string
  updated_at: string
  offer: string
  service?: string
  description: string
  /** EGP minor units. */
  amount: number
}
export type FeeComponentFilters = { offer?: string; service?: string }
const KEYS = ['offer', 'service'] as const
export function feeComponentFiltersOf(q: Record<string, unknown>): FeeComponentFilters {
  const f: FeeComponentFilters = {}
  for (const k of KEYS)
    if (q[k] !== undefined) {
      if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
      f[k] = (q[k] as string).toLowerCase()
    }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const feeComponentListing = (f: FeeComponentFilters) =>
  'fee-components:' + JSON.stringify(KEYS.map((k) => f[k]))
export const FEE_COMPONENT_FILTERS: string[] = [...KEYS]
