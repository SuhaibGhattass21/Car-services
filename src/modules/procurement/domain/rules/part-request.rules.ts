import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'

export const PART_STATES = [
  'requested',
  'sourcing',
  'unavailable',
  'available',
  'ordered',
  'issued',
  'cancelled',
]
/** States in which sourcing has not been committed to an order. */
export const OPEN_PART_STATES = ['requested', 'sourcing', 'unavailable', 'available']

export type PartRequest = {
  id: string
  version: number
  created_at: string
  updated_at: string
  work: string
  description: string
  qty: number
  unit: string
  specification: string
  condition: string
  brand?: string
  notes?: string
  requested_by: string
  needed?: string
  state: string
}
export const PART_FILTERS = ['work', 'requested_by', 'state']
export type PartFilters = Partial<Record<'work' | 'requested_by' | 'state', string>>
export function partFiltersOf(q: Record<string, unknown>): PartFilters {
  const f: PartFilters = {}
  for (const k of ['work', 'requested_by'] as const) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  if (q.state !== undefined) {
    if (typeof q.state !== 'string' || !PART_STATES.includes(q.state)) throw new InvalidInput()
    f.state = q.state
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const partListing = (f: PartFilters) =>
  'part-requests:' + JSON.stringify([f.work, f.requested_by, f.state])

export type NewPartRequest = {
  work: string
  description: string
  qty: bigint // scale 4
  unit: string
  specification: string
  condition: string
  brand?: string
  notes?: string
  needed?: string
}
export type PartAction =
  | { type: 'availability'; state: 'unavailable' | 'available'; offer?: string }
  | { type: 'cancel'; reason: string }

const strict = (raw: unknown, keys: string[]) => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new InvalidInput()
  const o = raw as Record<string, unknown>
  if (Object.keys(o).some((k) => !keys.includes(k))) throw new InvalidInput()
  return o
}
const text = (v: unknown, max = 4000) => {
  if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > max) throw new InvalidInput()
  return v.trim()
}
const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
/** Quantity is positive with at most four decimals; it is kept as whole ten-thousandths. */
function quantity(v: unknown) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 1_000_000) throw new InvalidInput()
  const scaled = Math.round(v * 1e4)
  if (scaled < 1 || Math.abs(scaled / 1e4 - v) > 1e-9) throw new InvalidInput()
  return BigInt(scaled)
}
export function newPartRequestOf(body: unknown): NewPartRequest {
  const b = strict(body, [
    'work',
    'description',
    'qty',
    'unit',
    'specification',
    'condition',
    'brand',
    'notes',
    'needed',
  ])
  const v: NewPartRequest = {
    work: id(b.work),
    description: text(b.description),
    qty: quantity(b.qty),
    unit: text(b.unit, 100),
    specification: text(b.specification),
    condition: text(b.condition, 200),
  }
  if (b.brand !== undefined) v.brand = text(b.brand, 500)
  if (b.notes !== undefined) v.notes = text(b.notes)
  if (b.needed !== undefined) {
    if (typeof b.needed !== 'string' || !isInstant(b.needed)) throw new InvalidInput()
    v.needed = new Date(b.needed).toISOString()
  }
  return v
}
export function partActionOf(type: PartAction['type'], body: unknown): PartAction {
  if (type === 'cancel') return { type, reason: text(strict(body, ['reason']).reason, 1000) }
  const o = strict(body, ['state', 'offer'])
  if (o.state !== 'unavailable' && o.state !== 'available') throw new InvalidInput()
  // An offer only supports availability.
  if (o.offer !== undefined && o.state !== 'available') throw new InvalidInput()
  return { type, state: o.state, offer: o.offer === undefined ? undefined : id(o.offer) }
}
