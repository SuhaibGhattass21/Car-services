import { InvalidInput } from '../../identity/domain/credentials'
import { isInstant, isUuid } from '../../identity/domain/paging'

/** Proposed limits. Not approved policy. */
export const MIN_MODEL_YEAR = 1950
export const MAX_MILEAGE = 2_000_000
export const TRANSFER_SKEW_MINUTES = 5
const VIN = /^[A-HJ-NPR-Z0-9]{17}$/
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩'

export type NewVehicle = {
  make: string
  model: string
  model_year: number
  plate: string
  color?: string
  vin?: string
  mileage?: number
  declaration: boolean
  customer_id?: string
}
export type VehiclePatch = { color?: string; vin?: string; mileage?: number; notes?: string }
export type Vehicle = {
  id: string
  version: number
  created_at: string
  updated_at: string
  make: string
  model: string
  model_year: number
  plate: string
  normalized_plate: string
  color?: string
  vin?: string
  mileage?: number
}
export type VehicleFilters = { make?: string; model?: string; color?: string }
export type Transfer = {
  new_customer: string
  consent: string
  shared_jobs: string[]
  effective_at: string
}

const uuid = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
const int = (v: unknown, min: number, max: number) => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new InvalidInput()
  return v
}
const strictObject = (body: unknown, keys: string[]) => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !keys.includes(k))) throw new InvalidInput()
  return b
}
/** Display text is kept as typed. Matching uses this form: no case, spaces or separators, Western digits. */
export function normalizePlate(plate: string) {
  const n = plate
    .normalize('NFKC')
    .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)))
    .toUpperCase()
    .replace(/[\s\-._/]+/g, '')
  if (n.length < 2 || n.length > 16 || !/^[A-Z0-9\u0621-\u064A]+$/.test(n)) throw new InvalidInput()
  return n
}
const vin = (v: unknown) => {
  if (typeof v !== 'string') throw new InvalidInput()
  const n = v.trim().toUpperCase()
  if (!VIN.test(n)) throw new InvalidInput()
  return n
}
export function newVehicleOf(body: unknown): NewVehicle {
  const b = strictObject(body, [
    'make',
    'model',
    'model_year',
    'plate',
    'color',
    'vin',
    'mileage',
    'declaration',
    'customer_id',
  ])
  if (typeof b.declaration !== 'boolean' || typeof b.plate !== 'string') throw new InvalidInput()
  const plate = b.plate.trim()
  normalizePlate(plate)
  const maxYear = new Date().getUTCFullYear() + 1
  const v: NewVehicle = {
    make: uuid(b.make),
    model: uuid(b.model),
    model_year: int(b.model_year, MIN_MODEL_YEAR, maxYear),
    plate,
    declaration: b.declaration,
  }
  if (b.color !== undefined) v.color = uuid(b.color)
  if (b.vin !== undefined) v.vin = vin(b.vin)
  if (b.mileage !== undefined) v.mileage = int(b.mileage, 0, MAX_MILEAGE)
  if (b.customer_id !== undefined) v.customer_id = uuid(b.customer_id)
  return v
}
export function vehiclePatchOf(body: unknown): VehiclePatch {
  const b = strictObject(body, ['color', 'vin', 'mileage', 'notes'])
  const p: VehiclePatch = {}
  if (b.color !== undefined) p.color = uuid(b.color)
  if (b.vin !== undefined) p.vin = vin(b.vin)
  if (b.mileage !== undefined) p.mileage = int(b.mileage, 0, MAX_MILEAGE)
  if (b.notes !== undefined) {
    if (typeof b.notes !== 'string' || b.notes.trim().length < 1 || b.notes.length > 2000)
      throw new InvalidInput()
    p.notes = b.notes.trim()
  }
  if (Object.keys(p).length === 0) throw new InvalidInput()
  return p
}
export function vehicleFiltersOf(q: Record<string, unknown>): VehicleFilters {
  const f: VehicleFilters = {}
  for (const k of ['make', 'model', 'color'] as const) if (q[k] !== undefined) f[k] = uuid(q[k])
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const vehicleListing = (f: VehicleFilters) =>
  'vehicles:' + JSON.stringify([f.make, f.model, f.color])
export const historyListing = (vehicle: string) => 'vehicle-history:' + vehicle
export function transferOf(body: unknown): Transfer {
  const b = strictObject(body, ['new_customer', 'consent', 'shared_jobs', 'effective_at'])
  if (!Array.isArray(b.shared_jobs) || b.shared_jobs.length > 100) throw new InvalidInput()
  const jobs = b.shared_jobs.map(uuid)
  if (new Set(jobs).size !== jobs.length) throw new InvalidInput()
  if (typeof b.effective_at !== 'string' || !isInstant(b.effective_at)) throw new InvalidInput()
  return {
    new_customer: uuid(b.new_customer),
    consent: uuid(b.consent),
    shared_jobs: jobs,
    effective_at: new Date(b.effective_at).toISOString(),
  }
}
