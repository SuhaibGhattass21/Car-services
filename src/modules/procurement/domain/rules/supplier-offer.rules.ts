import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'

export type SupplierOffer = {
  id: string
  version: number
  created_at: string
  updated_at: string
  part: string
  provider: string
  cost: number
  available: number
  valid_until?: string
  terms?: string
}
export const OFFER_FILTERS = ['part', 'provider']
export type OfferFilters = Partial<Record<'part' | 'provider', string>>
export function offerFiltersOf(q: Record<string, unknown>): OfferFilters {
  const f: OfferFilters = {}
  for (const k of OFFER_FILTERS as ('part' | 'provider')[]) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const offerListing = (f: OfferFilters) =>
  'supplier-offers:' + JSON.stringify([f.part, f.provider])

export type NewOffer = {
  part: string
  provider: string
  cost: number
  available: bigint // scale 4, may be zero
  valid_until?: string
  terms?: string
}
const MAX_MINOR = 1_000_000_000_000
const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
/** Available stock is not negative with at most four decimals; it is kept as whole ten-thousandths. */
function stock(v: unknown) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1_000_000) throw new InvalidInput()
  const scaled = Math.round(v * 1e4)
  if (Math.abs(scaled / 1e4 - v) > 1e-9) throw new InvalidInput()
  return BigInt(scaled)
}
export function newOfferOf(body: unknown): NewOffer {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (
    Object.keys(b).some(
      (k) => !['part', 'provider', 'cost', 'available', 'valid_until', 'terms'].includes(k),
    )
  )
    throw new InvalidInput()
  if (!Number.isInteger(b.cost) || (b.cost as number) < 0 || (b.cost as number) > MAX_MINOR)
    throw new InvalidInput()
  const v: NewOffer = {
    part: id(b.part),
    provider: id(b.provider),
    cost: b.cost as number,
    available: stock(b.available),
  }
  if (b.valid_until !== undefined) {
    if (typeof b.valid_until !== 'string' || !isInstant(b.valid_until)) throw new InvalidInput()
    v.valid_until = new Date(b.valid_until).toISOString()
  }
  if (b.terms !== undefined) {
    if (typeof b.terms !== 'string' || b.terms.trim().length < 1 || b.terms.trim().length > 4000)
      throw new InvalidInput()
    v.terms = b.terms.trim()
  }
  return v
}
