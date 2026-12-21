import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'
import type { ProviderKind } from '../enums/provider-kind.enum'

/** What can be seen of a partner when choosing one: what it can do and when. No prices or terms. */
export type PartnerAvailability = {
  id: string
  kind: ProviderKind
  capabilities: string[]
  availability?: string
}
export const PARTNER_FILTERS = ['make']
export type PartnerFilters = { make?: string }
export function partnerFiltersOf(q: Record<string, unknown>): PartnerFilters {
  if (q.make === undefined) return {}
  if (typeof q.make !== 'string' || !isUuid(q.make)) throw new InvalidInput()
  return { make: q.make.toLowerCase() }
}
/** Cursors are bound to the filters of the listing they came from. */
export const partnerListing = (f: PartnerFilters) => 'partners:' + (f.make ?? '')
