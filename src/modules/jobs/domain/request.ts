import { InvalidInput } from '../../identity/domain/credentials'
import { isInstant, isUuid } from '../../identity/domain/paging'
import { MAX_AHEAD_DAYS } from './appointment'
import { MAX_SERVICES, triageOf, type Triage } from './emergency'

export const REQUEST_STATES = [
  'submitted',
  'review',
  'fees',
  'held',
  'confirmed',
  'declined',
  'cancelled',
]
export const METHODS = ['roadside', 'onsite', 'pickup', 'dropoff', 'tow', 'undecided']
export type RequestRecord = {
  id: string
  version: number
  created_at: string
  updated_at: string
  ref: string
  owner?: string
  guest_phone: string
  contact_name: string
  verified_at?: string
  verification: string
  vehicle: string
  channel: string
  priority: string
  hazard: boolean
  issue: string
  district?: string
  address?: string
  lat?: number
  lon?: number
  preferred_at?: string
  method: string
  creator?: string
  parent_job?: string
  state: string
}
const KEYS = ['owner', 'vehicle', 'district', 'creator', 'parent_job'] as const
export type RequestFilters = Partial<Record<(typeof KEYS)[number], string>> & { state?: string }
export const REQUEST_FILTERS: string[] = [...KEYS, 'state']
export function requestFiltersOf(q: Record<string, unknown>): RequestFilters {
  const f: RequestFilters = {}
  for (const k of KEYS)
    if (q[k] !== undefined) {
      if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
      f[k] = (q[k] as string).toLowerCase()
    }
  if (q.state !== undefined) {
    if (typeof q.state !== 'string' || !REQUEST_STATES.includes(q.state)) throw new InvalidInput()
    f.state = q.state
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const requestListing = (f: RequestFilters) =>
  'requests:' + JSON.stringify(REQUEST_FILTERS.map((k) => f[k as keyof RequestFilters]))

export type NewRequest = {
  customer?: string
  vehicle: string
  service_ids: string[]
  issue: string
  priority: 'emergency' | 'scheduled'
  method: string
  address?: string
  lat?: number
  lon?: number
  preferred_at?: string
  triage?: Triage
  authorization?: string
}
const uuid = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
const text = (v: unknown, max: number) => {
  if (typeof v !== 'string' || v.trim().length < 1 || v.length > max) throw new InvalidInput()
  return v.trim()
}
const degrees = (v: unknown, lim: number) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > lim) throw new InvalidInput()
  return Math.round(v * 1e6) / 1e6
}
export function newRequestOf(body: unknown): NewRequest {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  const keys = [
    'customer',
    'vehicle',
    'service_ids',
    'issue',
    'priority',
    'method',
    'address',
    'lat',
    'lon',
    'preferred_at',
    'triage',
    'authorization',
  ]
  if (Object.keys(b).some((k) => !keys.includes(k))) throw new InvalidInput()
  if (!Array.isArray(b.service_ids) || b.service_ids.length < 1 || b.service_ids.length > MAX_SERVICES)
    throw new InvalidInput()
  const services = b.service_ids.map(uuid)
  if (new Set(services).size !== services.length) throw new InvalidInput()
  if (b.priority !== 'emergency' && b.priority !== 'scheduled') throw new InvalidInput()
  if (typeof b.method !== 'string' || !METHODS.includes(b.method)) throw new InvalidInput()
  const r: NewRequest = {
    vehicle: uuid(b.vehicle),
    service_ids: services,
    issue: text(b.issue, 2000),
    priority: b.priority,
    method: b.method,
  }
  if (b.customer !== undefined) r.customer = uuid(b.customer)
  if (b.authorization !== undefined) r.authorization = uuid(b.authorization)
  // A place is an address, or a complete pin. A pin is a pair.
  if ((b.lat === undefined) !== (b.lon === undefined)) throw new InvalidInput()
  if (b.address !== undefined) r.address = text(b.address, 500)
  if (b.lat !== undefined) {
    r.lat = degrees(b.lat, 90)
    r.lon = degrees(b.lon, 180)
  }
  if (r.address === undefined && r.lat === undefined) throw new InvalidInput()
  if (b.preferred_at !== undefined) {
    if (typeof b.preferred_at !== 'string' || !isInstant(b.preferred_at)) throw new InvalidInput()
    r.preferred_at = new Date(b.preferred_at).toISOString()
  }
  if (b.triage !== undefined) r.triage = triageOf(b.triage)
  // A scheduled visit needs a time, and an emergency needs its triage answers.
  if (r.priority === 'scheduled' && r.preferred_at === undefined) throw new InvalidInput()
  if (r.priority === 'emergency' && r.triage === undefined) throw new InvalidInput()
  return r
}
/** Proposed. A scheduled time must be in the future and no further out than a visit can be booked. */
export const preferredOk = (iso: string, now = Date.now()) => {
  const t = new Date(iso).getTime()
  return t > now && t <= now + MAX_AHEAD_DAYS * 86400_000
}
