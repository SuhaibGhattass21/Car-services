import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'
import { TRACKING_STATES, type TrackingState } from '../enums/tracking-state.enum'

/** A binding between a position source and the vehicle or unit it follows. */
export type Tracking = {
  id: string
  version: number
  created_at: string
  updated_at: string
  job?: string
  vehicle?: string
  unit?: string
  device: string
  authority: string
  starts: string
  ends?: string
  state: TrackingState
}
export const TRACKING_FILTERS = ['job', 'vehicle', 'unit', 'authority', 'state']
const TRACKING_IDS = ['job', 'vehicle', 'unit', 'authority'] as const
export type TrackingFilters = Partial<Record<(typeof TRACKING_IDS)[number] | 'state', string>>
export function trackingFiltersOf(q: Record<string, unknown>): TrackingFilters {
  const f: TrackingFilters = {}
  for (const k of TRACKING_IDS) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  if (q.state !== undefined) {
    if (!(TRACKING_STATES as readonly string[]).includes(q.state as string)) throw new InvalidInput()
    f.state = q.state as string
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const trackingListing = (f: TrackingFilters) =>
  'tracking:' + JSON.stringify([f.job, f.vehicle, f.unit, f.authority, f.state])

export type NewTracking = {
  job?: string
  vehicle?: string
  unit?: string
  device: string
  authority: string
}
/** Exactly one subject: a unit, or a customer vehicle on a job. */
export function newTrackingOf(body: unknown): NewTracking {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['job', 'vehicle', 'unit', 'device', 'authority'].includes(k)))
    throw new InvalidInput()
  const id = (v: unknown) => {
    if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
    return v.toLowerCase()
  }
  if (typeof b.device !== 'string' || b.device.trim().length < 1 || b.device.trim().length > 200)
    throw new InvalidInput()
  const v: NewTracking = { device: b.device.trim(), authority: id(b.authority) }
  if ((b.vehicle === undefined) === (b.unit === undefined)) throw new InvalidInput()
  if (b.vehicle !== undefined) {
    if (b.job === undefined) throw new InvalidInput()
    v.vehicle = id(b.vehicle)
  } else v.unit = id(b.unit)
  if (b.job !== undefined) v.job = id(b.job)
  return v
}

export type EndTracking = { reason: string }
export function endTrackingOf(body: unknown): EndTracking {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => k !== 'reason')) throw new InvalidInput()
  if (typeof b.reason !== 'string' || b.reason.trim().length < 1 || b.reason.trim().length > 1000)
    throw new InvalidInput()
  return { reason: b.reason.trim() }
}

/** What a device may send in one batch, and how far a reading may be from now. */
export const MAX_POINTS = 500
export const POSITION_SKEW_MS = 60_000
export type Point = {
  event_key: string
  captured: string
  lat: number
  lon: number
  accuracy_m?: number
}
export function pointsOf(body: unknown): Point[] {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => k !== 'points')) throw new InvalidInput()
  if (!Array.isArray(b.points) || b.points.length < 1 || b.points.length > MAX_POINTS)
    throw new InvalidInput()
  return b.points.map((raw) => {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new InvalidInput()
    const p = raw as Record<string, unknown>
    if (Object.keys(p).some((k) => !['event_key', 'captured', 'lat', 'lon', 'accuracy_m'].includes(k)))
      throw new InvalidInput()
    if (typeof p.event_key !== 'string' || p.event_key.length < 1 || p.event_key.length > 200)
      throw new InvalidInput()
    if (typeof p.captured !== 'string' || !isInstant(p.captured)) throw new InvalidInput()
    const deg = (v: unknown, limit: number) => {
      if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > limit) throw new InvalidInput()
      // Six decimals is what the record keeps.
      return Math.round(v * 1e6) / 1e6
    }
    const out: Point = {
      event_key: p.event_key,
      captured: new Date(p.captured).toISOString(),
      lat: deg(p.lat, 90),
      lon: deg(p.lon, 180),
    }
    if (p.accuracy_m !== undefined) {
      if (typeof p.accuracy_m !== 'number' || !Number.isFinite(p.accuracy_m) || p.accuracy_m < 0)
        throw new InvalidInput()
      out.accuracy_m = Math.round(p.accuracy_m * 1e4) / 1e4
    }
    return out
  })
}

/** One stored reading as the trail shows it. */
export type PositionItem = {
  id: string
  captured: string
  lat: number
  lon: number
  accuracy_m?: number
}
export type PositionRange = { from: string; until: string }
const MAX_RANGE_MS = 31 * 24 * 3600 * 1000
/** The window of a trail request: both ends required, in order, and not wider than a month. */
export function positionRangeOf(q: Record<string, unknown>): PositionRange {
  const at = (v: unknown) => {
    if (typeof v !== 'string' || !isInstant(v)) throw new InvalidInput()
    return new Date(v).toISOString()
  }
  const r = { from: at(q.from), until: at(q.until) }
  const span = Date.parse(r.until) - Date.parse(r.from)
  if (span < 0 || span > MAX_RANGE_MS) throw new InvalidInput()
  return r
}
export const positionListing = (tracking: string, r: PositionRange) =>
  `positions:${tracking}:${r.from}:${r.until}`
