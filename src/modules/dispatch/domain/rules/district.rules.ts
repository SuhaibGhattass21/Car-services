import { InvalidInput } from '../../../../shared/errors'

export type District = {
  id: string
  version: number
  created_at: string
  updated_at: string
  code: string
  name: string
  boundary: Polygon
  active: boolean
}
export type Polygon = { type: 'Polygon'; coordinates: number[][][] }
export type NewDistrict = { code: string; name: string; boundary: Polygon; active: boolean }
export type EligibleTeam = { id: string; name: string; skills: string[]; status: string }

const position = (p: unknown): p is [number, number] =>
  Array.isArray(p) &&
  p.length === 2 &&
  p.every((n) => typeof n === 'number' && Number.isFinite(n)) &&
  p[0] >= -180 &&
  p[0] <= 180 &&
  p[1] >= -90 &&
  p[1] <= 90
/** A GeoJSON polygon: each ring has at least four positions and ends where it starts. */
export function polygonOf(v: unknown): Polygon {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new InvalidInput()
  const b = v as Record<string, unknown>
  if (Object.keys(b).some((k) => k !== 'type' && k !== 'coordinates')) throw new InvalidInput()
  if (b.type !== 'Polygon' || !Array.isArray(b.coordinates) || b.coordinates.length < 1)
    throw new InvalidInput()
  for (const ring of b.coordinates) {
    if (!Array.isArray(ring) || ring.length < 4 || !ring.every(position)) throw new InvalidInput()
    const [a, z] = [ring[0] as number[], ring[ring.length - 1] as number[]]
    if (a[0] !== z[0] || a[1] !== z[1]) throw new InvalidInput()
  }
  return { type: 'Polygon', coordinates: b.coordinates as number[][][] }
}
/** A district's code and name are trimmed text; it is active or not from the start. */
export function newDistrictOf(body: unknown): NewDistrict {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['code', 'name', 'boundary', 'active'].includes(k)))
    throw new InvalidInput()
  const text = (v: unknown, max: number) => {
    if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > max) throw new InvalidInput()
    return v.trim()
  }
  if (typeof b.active !== 'boolean') throw new InvalidInput()
  return {
    code: text(b.code, 50),
    name: text(b.name, 200),
    boundary: polygonOf(b.boundary),
    active: b.active,
  }
}
/** Cursors are bound to the listing they came from. */
export const districtListing = 'districts'
export const eligibleListing = (district: string, job: string) => `eligible:${district}:${job}`
