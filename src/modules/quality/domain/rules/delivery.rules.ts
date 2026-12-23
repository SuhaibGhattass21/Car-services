import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'

const obj = (body: unknown, allowed: string[]) => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !allowed.includes(k))) throw new InvalidInput()
  return b
}
const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
const text = (v: unknown, max = 1000) => {
  if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > max) throw new InvalidInput()
  return v.trim()
}
const instant = (v: unknown) => {
  if (typeof v !== 'string' || !isInstant(v)) throw new InvalidInput()
  return new Date(v).toISOString()
}
export const DELIVERY_STATES = ['planned', 'rescheduled', 'failed', 'completed']
export const DELIVERY_METHODS = ['collection', 'home']

export type NewDelivery = {
  custody: string
  job: string
  method: 'collection' | 'home'
  location: string
  recipient: string
  planned: string
  leg?: string
}
export function newDeliveryOf(body: unknown): NewDelivery {
  const b = obj(body, ['custody', 'job', 'method', 'location', 'recipient', 'planned', 'leg'])
  if (!DELIVERY_METHODS.includes(b.method as string)) throw new InvalidInput()
  const v: NewDelivery = {
    custody: id(b.custody),
    job: id(b.job),
    method: b.method as NewDelivery['method'],
    location: text(b.location, 500),
    recipient: text(b.recipient, 200),
    planned: instant(b.planned),
  }
  if (b.leg !== undefined) v.leg = id(b.leg)
  return v
}

export type DeliveryOutcome =
  | { event: 'reschedule'; planned: string; reason?: string }
  | { event: 'fail'; reason: string }
  | { event: 'complete'; handover: string }
/** Each event takes exactly the fields it needs. */
export function deliveryOutcomeOf(body: unknown): DeliveryOutcome {
  const b = obj(body, ['event', 'planned', 'handover', 'reason'])
  const only = (...keys: string[]) => {
    for (const k of ['planned', 'handover', 'reason'])
      if (b[k] !== undefined && !keys.includes(k)) throw new InvalidInput()
  }
  if (b.event === 'reschedule') {
    only('planned', 'reason')
    const v: DeliveryOutcome = { event: 'reschedule', planned: instant(b.planned) }
    if (b.reason !== undefined) v.reason = text(b.reason)
    return v
  }
  if (b.event === 'fail') {
    only('reason')
    return { event: 'fail', reason: text(b.reason) }
  }
  if (b.event === 'complete') {
    only('handover')
    return { event: 'complete', handover: id(b.handover) }
  }
  throw new InvalidInput()
}

export type Delivery = {
  id: string
  version: number
  created_at: string
  updated_at: string
  custody: string
  job: string
  method: string
  location: string
  recipient: string
  planned: string
  leg?: string
  return_event?: string
  reason?: string
  state: string
}
export const DELIVERY_FILTERS = ['custody', 'job', 'leg', 'return_event', 'state']
export type DeliveryFilters = Partial<
  Record<'custody' | 'job' | 'leg' | 'return_event' | 'state', string>
>
export function deliveryFiltersOf(q: Record<string, unknown>): DeliveryFilters {
  const f: DeliveryFilters = {}
  for (const k of ['custody', 'job', 'leg', 'return_event'] as const) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  if (q.state !== undefined) {
    if (!DELIVERY_STATES.includes(q.state as string)) throw new InvalidInput()
    f.state = q.state as string
  }
  return f
}
export const deliveryListing = (f: DeliveryFilters) =>
  'deliveries:' + JSON.stringify([f.custody, f.job, f.leg, f.return_event, f.state])
