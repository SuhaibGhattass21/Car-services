import { DISPATCH_STATES } from '../enums/dispatch-state.enum'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export type Dispatch = {
  id: string
  version: number
  created_at: string
  updated_at: string
  job: string
  team: string
  district: string
  engineer?: string
  technician?: string
  driver?: string
  unit?: string
  tow_provider?: string
  origin: string
  destination?: string
  route?: string
  eta?: string
  readiness: unknown
  assigned: string
  accepted?: string
  arrived?: string
  finished?: string
  reason?: string
  state: string
}
const IDS = [
  'job',
  'team',
  'district',
  'engineer',
  'technician',
  'driver',
  'unit',
  'tow_provider',
] as const
export type DispatchFilters = { [K in (typeof IDS)[number]]?: string } & { state?: string }
export const DISPATCH_FILTERS: string[] = [...IDS, 'state']
export function dispatchFiltersOf(q: Record<string, unknown>): DispatchFilters {
  const f: DispatchFilters = {}
  for (const k of IDS)
    if (q[k] !== undefined) {
      if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
      f[k] = (q[k] as string).toLowerCase()
    }
  if (q.state !== undefined) {
    if (!(DISPATCH_STATES as readonly string[]).includes(q.state as string)) throw new InvalidInput()
    f.state = q.state as string
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const dispatchListing = (f: DispatchFilters) =>
  'dispatches:' + JSON.stringify([...IDS, 'state'].map((k) => f[k as keyof DispatchFilters]))

export const DISPATCH_EVENTS = ['accept', 'arrive', 'finish', 'fail', 'cancel'] as const
export type DispatchEvent = (typeof DISPATCH_EVENTS)[number]
export type DispatchStatusChange = { event: DispatchEvent; reason?: string; captured: string }
/** From which states each event may happen, and where it leads. */
export const TRANSITIONS: Record<DispatchEvent, { from: string[]; to: string }> = {
  accept: { from: ['assigned'], to: 'accepted' },
  arrive: { from: ['accepted'], to: 'arrived' },
  finish: { from: ['arrived'], to: 'completed' },
  fail: { from: ['assigned', 'accepted', 'arrived'], to: 'failed' },
  cancel: { from: ['assigned', 'accepted', 'arrived'], to: 'cancelled' },
}
export function statusChangeOf(body: unknown): DispatchStatusChange {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['event', 'reason', 'captured'].includes(k))) throw new InvalidInput()
  if (!(DISPATCH_EVENTS as readonly string[]).includes(b.event as string)) throw new InvalidInput()
  if (
    typeof b.captured !== 'string' ||
    Number.isNaN(Date.parse(b.captured)) ||
    !/[zZ]|[+-]\d\d:?\d\d$/.test(b.captured)
  )
    throw new InvalidInput()
  const v: DispatchStatusChange = {
    event: b.event as DispatchEvent,
    captured: new Date(b.captured).toISOString(),
  }
  if (b.reason !== undefined) {
    if (typeof b.reason !== 'string' || b.reason.trim().length < 1 || b.reason.length > 1000)
      throw new InvalidInput()
    v.reason = b.reason.trim()
  }
  // A failure or cancellation must say why.
  if ((v.event === 'fail' || v.event === 'cancel') && !v.reason) throw new InvalidInput()
  return v
}
