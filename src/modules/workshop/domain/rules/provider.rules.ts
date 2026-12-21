import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'
import { PROVIDER_KINDS, type ProviderKind } from '../enums/provider-kind.enum'

export type Contact = { name: string; phone: string; role?: string; email?: string }
/** A provider as the directory shows it. Pricing, terms and the contract are read apart, as commercial data. */
export type Provider = {
  id: string
  version: number
  created_at: string
  updated_at: string
  name: string
  kind: ProviderKind
  internal: boolean
  phone: string
  address: string
  lat?: number
  lon?: number
  contacts: { people: Contact[] }
  capabilities: string[]
  availability?: string
  rating?: number
  active: boolean
}
/** What Finance and Procurement may read of the commercial side. */
export type ProviderCommercial = { id: string; pricing?: string; terms?: string; contract?: string }

export const PROVIDER_FILTERS = ['contract']
export type ProviderFilters = { contract?: string }
export function providerFiltersOf(q: Record<string, unknown>): ProviderFilters {
  if (q.contract === undefined) return {}
  if (typeof q.contract !== 'string' || !isUuid(q.contract)) throw new InvalidInput()
  return { contract: q.contract.toLowerCase() }
}
/** Cursors are bound to the filters of the listing they came from. */
export const providerListing = (f: ProviderFilters) => 'providers:' + (f.contract ?? '')

export type NewProvider = {
  name: string
  kind: ProviderKind
  internal: boolean
  phone: string
  address: string
  lat?: number
  lon?: number
  contacts: { people: Contact[] }
  capabilities: string[]
  pricing?: string
  terms?: string
  contract?: string
  availability?: string
  active: boolean
}
const PHONE = /^\+[1-9][0-9]{6,14}$/
const text = (v: unknown, max = 2000) => {
  if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > max) throw new InvalidInput()
  return v.trim()
}
const phone = (v: unknown) => {
  if (typeof v !== 'string' || !PHONE.test(v)) throw new InvalidInput()
  return v
}
function contactsOf(v: unknown): { people: Contact[] } {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new InvalidInput()
  const c = v as Record<string, unknown>
  if (Object.keys(c).some((k) => k !== 'people') || !Array.isArray(c.people) || c.people.length > 50)
    throw new InvalidInput()
  return {
    people: c.people.map((raw) => {
      if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new InvalidInput()
      const p = raw as Record<string, unknown>
      if (Object.keys(p).some((k) => !['name', 'phone', 'role', 'email'].includes(k)))
        throw new InvalidInput()
      const out: Contact = { name: text(p.name, 200), phone: phone(p.phone) }
      if (p.role !== undefined) out.role = text(p.role, 200)
      if (p.email !== undefined) out.email = text(p.email, 320)
      return out
    }),
  }
}
export function newProviderOf(body: unknown): NewProvider {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  const allowed = [
    'name',
    'kind',
    'internal',
    'phone',
    'address',
    'lat',
    'lon',
    'contacts',
    'capabilities',
    'pricing',
    'terms',
    'contract',
    'availability',
    'active',
  ]
  if (Object.keys(b).some((k) => !allowed.includes(k))) throw new InvalidInput()
  if (!(PROVIDER_KINDS as readonly string[]).includes(b.kind as string)) throw new InvalidInput()
  if (typeof b.internal !== 'boolean' || typeof b.active !== 'boolean') throw new InvalidInput()
  if (!Array.isArray(b.capabilities) || b.capabilities.length > 100) throw new InvalidInput()
  const capabilities = b.capabilities.map((c) => text(c, 100))
  if (new Set(capabilities).size !== capabilities.length) throw new InvalidInput()
  const v: NewProvider = {
    name: text(b.name, 200),
    kind: b.kind as ProviderKind,
    internal: b.internal,
    phone: phone(b.phone),
    address: text(b.address, 500),
    contacts: contactsOf(b.contacts),
    capabilities,
    active: b.active,
  }
  if ((b.lat === undefined) !== (b.lon === undefined)) throw new InvalidInput()
  if (b.lat !== undefined) {
    const deg = (x: unknown, limit: number) => {
      if (typeof x !== 'number' || !Number.isFinite(x) || Math.abs(x) > limit) throw new InvalidInput()
      // Six decimals is what the record keeps.
      return Math.round(x * 1e6) / 1e6
    }
    v.lat = deg(b.lat, 90)
    v.lon = deg(b.lon, 180)
  }
  if (b.pricing !== undefined) v.pricing = text(b.pricing)
  if (b.terms !== undefined) v.terms = text(b.terms)
  if (b.availability !== undefined) v.availability = text(b.availability, 500)
  if (b.contract !== undefined) {
    if (typeof b.contract !== 'string' || !isUuid(b.contract)) throw new InvalidInput()
    v.contract = b.contract.toLowerCase()
  }
  return v
}
