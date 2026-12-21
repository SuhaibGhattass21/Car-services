import { INTERACTION_CHANNELS, type InteractionChannel } from '../enums/interaction-channel.enum'
import { INTERACTION_DIRECTIONS, type InteractionDirection } from '../enums/interaction-direction.enum'
import {
  INTERACTION_VISIBILITIES,
  type InteractionVisibility,
} from '../enums/interaction-visibility.enum'
import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'

/** Proposed limits. Not approved policy. */
export const MAX_SUMMARY = 2000
export const MAX_OUTCOME = 500
export const INTERACTION_SKEW_MINUTES = 5
export type NewInteraction = {
  customer?: string
  request?: string
  job?: string
  channel: InteractionChannel
  direction: InteractionDirection
  occurred: string
  summary: string
  outcome: string
  follow_up?: string
  visibility: InteractionVisibility
}
export type Interaction = NewInteraction & {
  id: string
  version: number
  created_at: string
  updated_at: string
  agent: string
  completed?: string
}
export type InteractionFilters = { customer?: string; request?: string; job?: string; agent?: string }

const uuid = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
const text = (v: unknown, max: number) => {
  if (typeof v !== 'string' || v.trim().length < 1 || v.length > max) throw new InvalidInput()
  return v.trim()
}
const strict = (body: unknown, keys: string[]) => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !keys.includes(k))) throw new InvalidInput()
  return b
}
const instant = (v: unknown) => {
  if (typeof v !== 'string' || !isInstant(v)) throw new InvalidInput()
  return new Date(v).toISOString()
}
export function newInteractionOf(body: unknown): NewInteraction {
  const b = strict(body, [
    'customer',
    'request',
    'job',
    'channel',
    'direction',
    'occurred',
    'summary',
    'outcome',
    'follow_up',
    'visibility',
  ])
  if (!(INTERACTION_CHANNELS as readonly string[]).includes(b.channel as string))
    throw new InvalidInput()
  if (!(INTERACTION_DIRECTIONS as readonly string[]).includes(b.direction as string))
    throw new InvalidInput()
  if (!(INTERACTION_VISIBILITIES as readonly string[]).includes(b.visibility as string))
    throw new InvalidInput()
  const v: NewInteraction = {
    channel: b.channel as NewInteraction['channel'],
    direction: b.direction as NewInteraction['direction'],
    occurred: instant(b.occurred),
    summary: text(b.summary, MAX_SUMMARY),
    outcome: text(b.outcome, MAX_OUTCOME),
    visibility: b.visibility as NewInteraction['visibility'],
  }
  for (const k of ['customer', 'request', 'job'] as const) if (b[k] !== undefined) v[k] = uuid(b[k])
  // A log entry has to be about something.
  if (!v.customer && !v.request && !v.job) throw new InvalidInput()
  if (b.follow_up !== undefined) {
    v.follow_up = instant(b.follow_up)
    if (new Date(v.follow_up) <= new Date(v.occurred)) throw new InvalidInput()
  }
  return v
}
export const completionOf = (body: unknown) => ({
  outcome: text(strict(body, ['outcome']).outcome, MAX_OUTCOME),
})
export function interactionFiltersOf(q: Record<string, unknown>): InteractionFilters {
  const f: InteractionFilters = {}
  for (const k of ['customer', 'request', 'job', 'agent'] as const)
    if (q[k] !== undefined) f[k] = uuid(q[k])
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const interactionListing = (f: InteractionFilters) =>
  'interactions:' + JSON.stringify([f.customer, f.request, f.job, f.agent])
