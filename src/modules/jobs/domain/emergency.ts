import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

/** Proposed limits. Not approved policy. */
export const MAX_OPEN_GUEST_REQUESTS = 3
export const MAX_SERVICES = 10
export const MAX_EVIDENCE_ASSETS = 10
export const CONTACT_CODE_MINUTES = 5
const YNU = ['yes', 'no', 'unknown', 'na']
export type Triage = {
  starts: string
  smoke: string
  leak: string
  hot: string
  fuel_smell: string
  road_hazard: string
  preference: string
  notes?: string
}
export type NewEmergency = {
  phone: string
  name: string
  vehicle: { make: string; model: string; model_year: number; plate: string }
  issue: string
  address?: string
  lat?: number
  lon?: number
  service_ids: string[]
  triage: Triage
}
const strict = (body: unknown, keys: string[]) => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !keys.includes(k))) throw new InvalidInput()
  return b
}
const uuid = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
const text = (v: unknown, max: number) => {
  if (typeof v !== 'string' || v.trim().length < 1 || v.length > max) throw new InvalidInput()
  return v.trim()
}
const phone = (v: unknown) => {
  if (typeof v !== 'string' || !/^\+[1-9][0-9]{6,14}$/.test(v)) throw new InvalidInput()
  return v
}
const degrees = (v: unknown, lim: number) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > lim) throw new InvalidInput()
  return Math.round(v * 1e6) / 1e6
}
export function triageOf(v: unknown): Triage {
  const b = strict(v, [
    'starts',
    'smoke',
    'leak',
    'hot',
    'fuel_smell',
    'road_hazard',
    'preference',
    'notes',
  ])
  const t: Triage = {
    preference: '',
    starts: '',
    smoke: '',
    leak: '',
    hot: '',
    fuel_smell: '',
    road_hazard: '',
  }
  for (const k of ['starts', 'smoke', 'leak', 'hot', 'fuel_smell', 'road_hazard'] as const) {
    if (!YNU.includes(b[k] as string)) throw new InvalidInput()
    t[k] = b[k] as string
  }
  if (!['onsite', 'tow', 'unknown', 'na'].includes(b.preference as string)) throw new InvalidInput()
  t.preference = b.preference as string
  if (b.notes !== undefined) t.notes = text(b.notes, 1000)
  return t
}
export function newEmergencyOf(body: unknown): NewEmergency {
  const b = strict(body, [
    'phone',
    'name',
    'vehicle',
    'issue',
    'address',
    'lat',
    'lon',
    'service_ids',
    'triage',
  ])
  const car = strict(b.vehicle, ['make', 'model', 'model_year', 'plate'])
  const year = car.model_year
  if (
    typeof year !== 'number' ||
    !Number.isInteger(year) ||
    year < 1950 ||
    year > new Date().getUTCFullYear() + 1
  )
    throw new InvalidInput()
  if (!Array.isArray(b.service_ids) || b.service_ids.length < 1 || b.service_ids.length > MAX_SERVICES)
    throw new InvalidInput()
  const services = b.service_ids.map(uuid)
  if (new Set(services).size !== services.length) throw new InvalidInput()
  const e: NewEmergency = {
    phone: phone(b.phone),
    name: text(b.name, 120),
    vehicle: {
      make: uuid(car.make),
      model: uuid(car.model),
      model_year: year,
      plate: text(car.plate, 32),
    },
    issue: text(b.issue, 2000),
    service_ids: services,
    triage: triageOf(b.triage),
  }
  // A place is an address, or a complete pin. A pin is a pair.
  if ((b.lat === undefined) !== (b.lon === undefined)) throw new InvalidInput()
  if (b.address !== undefined) e.address = text(b.address, 500)
  if (b.lat !== undefined) {
    e.lat = degrees(b.lat, 90)
    e.lon = degrees(b.lon, 180)
  }
  if (e.address === undefined && e.lat === undefined) throw new InvalidInput()
  return e
}
/** Proposed. Anything dangerous on the road or around the vehicle marks the request as a hazard. */
export const hazardOf = (t: Triage) =>
  t.road_hazard === 'yes' || t.fuel_smell === 'yes' || t.smoke === 'yes' || t.leak === 'yes'
/** Proposed. A hazard needs a technical callback before dispatch. Otherwise Operations decides. */
export const verificationOf = (t: Triage) => (hazardOf(t) ? 'required' : 'unassessed')
export const methodOf = (t: Triage) =>
  t.preference === 'onsite' ? 'roadside' : t.preference === 'tow' ? 'tow' : 'undecided'
export const refOf = (id: string) => 'EM-' + id.replace(/-/g, '').slice(0, 12).toUpperCase()
export function contactOf(body: unknown) {
  const b = strict(body, ['challenge_id', 'code'])
  if (typeof b.code !== 'string' || b.code.length < 1 || b.code.length > 20) throw new InvalidInput()
  return { challenge: uuid(b.challenge_id), code: b.code }
}
export const resendOf = (body: unknown) => ({ phone: phone(strict(body, ['phone']).phone) })
export function evidenceOf(body: unknown) {
  const b = strict(body, ['assets'])
  if (!Array.isArray(b.assets) || b.assets.length < 1 || b.assets.length > MAX_EVIDENCE_ASSETS)
    throw new InvalidInput()
  const assets = b.assets.map(uuid)
  if (new Set(assets).size !== assets.length) throw new InvalidInput()
  return { assets }
}
