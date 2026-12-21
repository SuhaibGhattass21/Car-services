import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'

export type Readiness = {
  qualifications: boolean
  equipment: boolean
  supplies: boolean
  vehicle_ready: boolean
  checklist: string[]
  notes?: string
}
export type NewDispatch = {
  team: string
  engineer?: string
  technician?: string
  driver?: string
  unit?: string
  tow_provider?: string
  /** ISO instant. */
  eta: string
  origin: string
  destination?: string
  route?: string
  readiness: Readiness
}
const KEYS = [
  'team',
  'engineer',
  'technician',
  'driver',
  'unit',
  'tow_provider',
  'eta',
  'origin',
  'destination',
  'route',
  'readiness',
]
const FLAGS = ['qualifications', 'equipment', 'supplies', 'vehicle_ready'] as const
const text = (v: unknown, max: number) => {
  if (typeof v !== 'string' || v.trim().length < 1 || v.length > max) throw new InvalidInput()
  return v.trim()
}
const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
export function readinessOf(v: unknown): Readiness {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new InvalidInput()
  const b = v as Record<string, unknown>
  if (Object.keys(b).some((k) => ![...FLAGS, 'checklist', 'notes'].includes(k))) throw new InvalidInput()
  for (const f of FLAGS) if (typeof b[f] !== 'boolean') throw new InvalidInput()
  if (!Array.isArray(b.checklist) || b.checklist.length > 100) throw new InvalidInput()
  const checklist = b.checklist.map(id)
  if (new Set(checklist).size !== checklist.length) throw new InvalidInput()
  const r: Readiness = {
    qualifications: b.qualifications as boolean,
    equipment: b.equipment as boolean,
    supplies: b.supplies as boolean,
    vehicle_ready: b.vehicle_ready as boolean,
    checklist,
  }
  if (b.notes !== undefined) r.notes = text(b.notes, 1000)
  return r
}
/** Operations picks the team, the people, the unit and the arrival time for a job. */
export function newDispatchOf(body: unknown): NewDispatch {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !KEYS.includes(k))) throw new InvalidInput()
  if (typeof b.eta !== 'string' || !isInstant(b.eta)) throw new InvalidInput()
  const v: NewDispatch = {
    team: id(b.team),
    eta: new Date(b.eta).toISOString(),
    origin: text(b.origin, 500),
    readiness: readinessOf(b.readiness),
  }
  for (const k of ['engineer', 'technician', 'driver', 'unit', 'tow_provider'] as const)
    if (b[k] !== undefined) v[k] = id(b[k])
  if (b.destination !== undefined) v.destination = text(b.destination, 500)
  if (b.route !== undefined) v.route = text(b.route, 2000)
  return v
}
/** The people a dispatch names, once each. */
export const crewOf = (v: NewDispatch) =>
  [v.engineer, v.technician, v.driver].filter((s): s is string => s !== undefined)
/** A dispatch cannot go out with a failed check. Names what is missing. */
export const missingChecks = (r: Readiness) => FLAGS.filter((f) => !r[f])
