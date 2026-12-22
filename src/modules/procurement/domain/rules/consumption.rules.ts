import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export type Consumption = {
  id: string
  version: number
  created_at: string
  updated_at: string
  work: string
  movement?: string
  description: string
  qty: number
  unit: string
  technician: string
}
export const CONSUMPTION_FILTERS = ['work', 'movement', 'technician']
export type ConsumptionFilters = Partial<Record<'work' | 'movement' | 'technician', string>>
export function consumptionFiltersOf(q: Record<string, unknown>): ConsumptionFilters {
  const f: ConsumptionFilters = {}
  for (const k of CONSUMPTION_FILTERS as ('work' | 'movement' | 'technician')[]) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const consumptionListing = (f: ConsumptionFilters) =>
  'consumptions:' + JSON.stringify([f.work, f.movement, f.technician])

export type NewConsumption = {
  work: string
  movement?: string
  description: string
  qty: bigint // scale 4
  unit: string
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
export function newConsumptionOf(body: unknown): NewConsumption {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['work', 'movement', 'description', 'qty', 'unit'].includes(k)))
    throw new InvalidInput()
  const v: NewConsumption = {
    work: id(b.work),
    description: text(b.description),
    qty: quantity(b.qty),
    unit: text(b.unit, 100),
  }
  if (b.movement !== undefined) v.movement = id(b.movement)
  return v
}
