import { HANDOVER_KINDS, type HandoverKind } from '../enums/handover-kind.enum'
import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'

export type NewHandover = {
  job: string
  kind: HandoverKind
  from_party: string
  to_party: string
  location: string
  captured: string
  lat?: number
  lon?: number
  pin_at?: string
  mileage?: number
  fuel_pct?: number
  exterior?: string
  interior?: string
  damage?: string
  belongings?: string
  keys?: string
  note?: string
  evidence?: string[]
  exception?: string
}
const TEXTS = ['exterior', 'interior', 'damage', 'belongings', 'keys', 'note'] as const
const ALLOWED = [
  'job',
  'kind',
  'from_party',
  'to_party',
  'location',
  'captured',
  'lat',
  'lon',
  'pin_at',
  'mileage',
  'fuel_pct',
  'evidence',
  'exception',
  ...TEXTS,
]
/** A draft packet: who hands over to whom, where and when, and the condition recorded at the time. */
export function newHandoverOf(body: unknown): NewHandover {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !ALLOWED.includes(k))) throw new InvalidInput()
  const id = (v: unknown) => {
    if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
    return v.toLowerCase()
  }
  const at = (v: unknown) => {
    if (typeof v !== 'string' || !isInstant(v)) throw new InvalidInput()
    return new Date(v).toISOString()
  }
  const text = (v: unknown, max = 2000) => {
    if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > max) throw new InvalidInput()
    return v.trim()
  }
  const int = (v: unknown, max: number) => {
    if (!Number.isInteger(v) || (v as number) < 0 || (v as number) > max) throw new InvalidInput()
    return v as number
  }
  const degrees = (v: unknown, limit: number) => {
    if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > limit) throw new InvalidInput()
    // Six decimals is what the record keeps.
    return Math.round(v * 1e6) / 1e6
  }
  if (!(HANDOVER_KINDS as readonly string[]).includes(b.kind as string)) throw new InvalidInput()
  const v: NewHandover = {
    job: id(b.job),
    kind: b.kind as HandoverKind,
    from_party: text(b.from_party, 200),
    to_party: text(b.to_party, 200),
    location: text(b.location, 500),
    captured: at(b.captured),
  }
  if ((b.lat === undefined) !== (b.lon === undefined)) throw new InvalidInput()
  if (b.lat !== undefined) {
    v.lat = degrees(b.lat, 90)
    v.lon = degrees(b.lon, 180)
  }
  if (b.pin_at !== undefined) {
    // A pin is a measured position, so it needs one.
    if (v.lat === undefined) throw new InvalidInput()
    v.pin_at = at(b.pin_at)
  }
  if (b.mileage !== undefined) v.mileage = int(b.mileage, 2147483647)
  if (b.fuel_pct !== undefined) v.fuel_pct = int(b.fuel_pct, 100)
  for (const k of TEXTS) if (b[k] !== undefined) v[k] = text(b[k])
  if (b.evidence !== undefined) {
    if (!Array.isArray(b.evidence) || b.evidence.length > 50) throw new InvalidInput()
    const ids = b.evidence.map(id)
    if (new Set(ids).size !== ids.length) throw new InvalidInput()
    v.evidence = ids
  }
  if (b.exception !== undefined) v.exception = id(b.exception)
  return v
}
