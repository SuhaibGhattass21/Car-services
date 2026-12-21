import { DELAY_SOURCES, type DelaySource } from '../enums/delay-source.enum'
import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'

export type Delay = {
  id: string
  version: number
  created_at: string
  updated_at: string
  job: string
  dispatch?: string
  source: string
  starts: string
  ends?: string
  reason: string
}
const KEYS = ['job', 'dispatch'] as const
export type DelayFilters = { job?: string; dispatch?: string }
export const DELAY_FILTERS: string[] = [...KEYS]
export function delayFiltersOf(q: Record<string, unknown>): DelayFilters {
  const f: DelayFilters = {}
  for (const k of KEYS)
    if (q[k] !== undefined) {
      if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
      f[k] = (q[k] as string).toLowerCase()
    }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const delayListing = (f: DelayFilters) => 'delays:' + JSON.stringify(KEYS.map((k) => f[k]))

export type NewDelay = {
  job: string
  dispatch?: string
  source: DelaySource
  /** ISO instants. */
  starts: string
  ends?: string
  reason: string
}
/** Operations documents a delay: who caused it, when it began, whether it has ended, and why. */
export function newDelayOf(body: unknown): NewDelay {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !['job', 'dispatch', 'source', 'starts', 'ends', 'reason'].includes(k)))
    throw new InvalidInput()
  const id = (v: unknown) => {
    if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
    return v.toLowerCase()
  }
  const at = (v: unknown) => {
    if (typeof v !== 'string' || !isInstant(v)) throw new InvalidInput()
    return new Date(v).toISOString()
  }
  if (!(DELAY_SOURCES as readonly string[]).includes(b.source as string)) throw new InvalidInput()
  if (typeof b.reason !== 'string' || b.reason.trim().length < 1 || b.reason.length > 1000)
    throw new InvalidInput()
  const v: NewDelay = {
    job: id(b.job),
    source: b.source as DelaySource,
    starts: at(b.starts),
    reason: b.reason.trim(),
  }
  if (b.dispatch !== undefined) v.dispatch = id(b.dispatch)
  if (b.ends !== undefined) {
    v.ends = at(b.ends)
    if (Date.parse(v.ends) < Date.parse(v.starts)) throw new InvalidInput()
  }
  return v
}
