import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'
import { LEG_KINDS, type LegKind } from '../enums/leg-kind.enum'
import { LEG_MODES, type LegMode } from '../enums/leg-mode.enum'
import { LEG_STATES, type LegState } from '../enums/leg-state.enum'

/** The full record of a movement leg. Fields not yet set are left out. */
export type Leg = {
  id: string
  version: number
  created_at: string
  updated_at: string
  job: string
  custody: string
  dispatch?: string
  kind: LegKind
  mode: LegMode
  origin: string
  destination: string
  offer?: string
  departure?: string
  arrival?: string
  planned: string
  started?: string
  finished?: string
  state: LegState
}
export const LEG_FILTERS = ['job', 'custody', 'dispatch', 'offer', 'departure', 'arrival', 'state']
const LEG_IDS = ['job', 'custody', 'dispatch', 'offer', 'departure', 'arrival'] as const
export type LegFilters = Partial<Record<(typeof LEG_IDS)[number] | 'state', string>>
export function legFiltersOf(q: Record<string, unknown>): LegFilters {
  const f: LegFilters = {}
  for (const k of LEG_IDS) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  if (q.state !== undefined) {
    if (!(LEG_STATES as readonly string[]).includes(q.state as string)) throw new InvalidInput()
    f.state = q.state as string
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const legListing = (f: LegFilters) =>
  'legs:' + JSON.stringify([f.job, f.custody, f.dispatch, f.offer, f.departure, f.arrival, f.state])

export type NewLeg = {
  job: string
  custody: string
  dispatch?: string
  kind: LegKind
  mode: LegMode
  origin: string
  destination: string
  offer?: string
  planned: string
}
/** A planned movement: what moves where, by what means, and when. */
export function newLegOf(body: unknown): NewLeg {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  const allowed = [
    'job',
    'custody',
    'dispatch',
    'kind',
    'mode',
    'origin',
    'destination',
    'offer',
    'planned',
  ]
  if (Object.keys(b).some((k) => !allowed.includes(k))) throw new InvalidInput()
  const id = (v: unknown) => {
    if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
    return v.toLowerCase()
  }
  const text = (v: unknown) => {
    if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > 500) throw new InvalidInput()
    return v.trim()
  }
  if (!(LEG_KINDS as readonly string[]).includes(b.kind as string)) throw new InvalidInput()
  if (!(LEG_MODES as readonly string[]).includes(b.mode as string)) throw new InvalidInput()
  if (typeof b.planned !== 'string' || !isInstant(b.planned)) throw new InvalidInput()
  const v: NewLeg = {
    job: id(b.job),
    custody: id(b.custody),
    kind: b.kind as LegKind,
    mode: b.mode as LegMode,
    origin: text(b.origin),
    destination: text(b.destination),
    planned: new Date(b.planned).toISOString(),
  }
  if (v.origin === v.destination) throw new InvalidInput()
  if (b.dispatch !== undefined) v.dispatch = id(b.dispatch)
  if (b.offer !== undefined) v.offer = id(b.offer)
  return v
}

export const LEG_EVENTS = ['authorize', 'depart', 'arrive', 'complete', 'cancel'] as const
export type LegEvent = (typeof LEG_EVENTS)[number]
export type LegTransition = { event: LegEvent; handover?: string; reason?: string }
/** Where each event may be taken from and where it leads. */
export const LEG_STEPS: Record<LegEvent, { from: LegState[]; to: LegState }> = {
  authorize: { from: ['planned'], to: 'authorized' },
  depart: { from: ['authorized'], to: 'moving' },
  arrive: { from: ['moving'], to: 'arrived' },
  complete: { from: ['arrived'], to: 'completed' },
  cancel: { from: ['planned', 'authorized'], to: 'cancelled' },
}
/** Authorizing and stopping a movement is for Operations; the crew reports its progress. */
export const OFFICE_EVENTS: LegEvent[] = ['authorize', 'cancel']
export function legTransitionOf(body: unknown): LegTransition {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['event', 'handover', 'reason'].includes(k))) throw new InvalidInput()
  if (!(LEG_EVENTS as readonly string[]).includes(b.event as string)) throw new InvalidInput()
  const t: LegTransition = { event: b.event as LegEvent }
  // A handover is the evidence for leaving or arriving, and means nothing for the other events.
  const needsHandover = t.event === 'depart' || t.event === 'arrive'
  if (b.handover !== undefined) {
    if (!needsHandover || typeof b.handover !== 'string' || !isUuid(b.handover)) throw new InvalidInput()
    t.handover = b.handover.toLowerCase()
  }
  if (b.reason !== undefined) {
    if (t.event !== 'cancel') throw new InvalidInput()
  }
  if (t.event === 'cancel') {
    if (typeof b.reason !== 'string' || b.reason.trim().length < 1 || b.reason.trim().length > 1000)
      throw new InvalidInput()
    t.reason = b.reason.trim()
  }
  return t
}
