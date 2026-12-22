import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'
import { RESOURCE_KINDS, type ResourceKind } from '../enums/resource-kind.enum'

export type Resource = {
  id: string
  version: number
  created_at: string
  updated_at: string
  workshop: string
  kind: ResourceKind
  staff?: string
  label: string
  specialty: string
  available: boolean
}
export const RESOURCE_FILTERS = ['workshop', 'staff']
export type ResourceFilters = Partial<Record<'workshop' | 'staff', string>>
export function resourceFiltersOf(q: Record<string, unknown>): ResourceFilters {
  const f: ResourceFilters = {}
  for (const k of ['workshop', 'staff'] as const) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const resourceListing = (f: ResourceFilters) =>
  'resources:' + JSON.stringify([f.workshop, f.staff])

export type NewResource = {
  workshop: string
  kind: ResourceKind
  staff?: string
  label: string
  specialty: string
  available: boolean
}
const text = (v: unknown, max: number) => {
  if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > max) throw new InvalidInput()
  return v.trim()
}
const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
/** A technician resource is a person, so it names a staff member; a bay or a tool never does. */
export function newResourceOf(body: unknown): NewResource {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  const allowed = ['workshop', 'kind', 'staff', 'label', 'specialty', 'available']
  if (Object.keys(b).some((k) => !allowed.includes(k))) throw new InvalidInput()
  if (!(RESOURCE_KINDS as readonly string[]).includes(b.kind as string)) throw new InvalidInput()
  if (typeof b.available !== 'boolean') throw new InvalidInput()
  if ((b.kind === 'technician') !== (b.staff !== undefined)) throw new InvalidInput()
  const v: NewResource = {
    workshop: id(b.workshop),
    kind: b.kind as ResourceKind,
    label: text(b.label, 200),
    specialty: text(b.specialty, 200),
    available: b.available,
  }
  if (b.staff !== undefined) v.staff = id(b.staff)
  return v
}
