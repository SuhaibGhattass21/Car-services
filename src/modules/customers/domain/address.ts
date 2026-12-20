import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

/** Proposed limits. Not approved policy. */
export const MAX_ADDRESSES = 20
export type NewAddress = {
  customer: string
  label: string
  detail: string
  contact?: string
  phone?: string
  lat?: number
  lon?: number
  preferred: boolean
}
export type Address = NewAddress & {
  id: string
  version: number
  created_at: string
  updated_at: string
}
export type AddressFilters = { customer?: string }

const text = (v: unknown, max: number) => {
  if (typeof v !== 'string' || v.trim().length < 1 || v.length > max) throw new InvalidInput()
  return v.trim()
}
export function newAddressOf(body: unknown): NewAddress {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  const keys = ['customer', 'label', 'detail', 'contact', 'phone', 'lat', 'lon', 'preferred']
  if (Object.keys(b).some((k) => !keys.includes(k))) throw new InvalidInput()
  if (typeof b.customer !== 'string' || !isUuid(b.customer) || typeof b.preferred !== 'boolean')
    throw new InvalidInput()
  const a: NewAddress = {
    customer: b.customer.toLowerCase(),
    label: text(b.label, 100),
    detail: text(b.detail, 500),
    preferred: b.preferred,
  }
  if (b.contact !== undefined) a.contact = text(b.contact, 100)
  if (b.phone !== undefined) {
    if (typeof b.phone !== 'string' || !/^\+[1-9][0-9]{6,14}$/.test(b.phone)) throw new InvalidInput()
    a.phone = b.phone
  }
  // A position is a pair. Six decimals is what the column keeps.
  if ((b.lat === undefined) !== (b.lon === undefined)) throw new InvalidInput()
  if (b.lat !== undefined) {
    if (
      typeof b.lat !== 'number' ||
      typeof b.lon !== 'number' ||
      !Number.isFinite(b.lat) ||
      !Number.isFinite(b.lon) ||
      Math.abs(b.lat) > 90 ||
      Math.abs(b.lon) > 180
    )
      throw new InvalidInput()
    a.lat = Math.round(b.lat * 1e6) / 1e6
    a.lon = Math.round(b.lon * 1e6) / 1e6
  }
  return a
}
export function addressFiltersOf(q: Record<string, unknown>): AddressFilters {
  const f: AddressFilters = {}
  if (q.customer !== undefined) {
    if (typeof q.customer !== 'string' || !isUuid(q.customer)) throw new InvalidInput()
    f.customer = q.customer.toLowerCase()
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const addressListing = (f: AddressFilters) => 'addresses:' + JSON.stringify([f.customer])
