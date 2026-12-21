import { createHash } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'
import type { HandoverKind } from '../enums/handover-kind.enum'
import { HANDOVER_STATES, type HandoverState } from '../enums/handover-state.enum'

/** How recent a location pin must be when the packet is sealed. The real window is still open (OP-15). */
export const FRESH_PIN_SECONDS = 900
/** A little slack for clocks that disagree. */
export const SKEW_MS = 60_000

export type Handover = {
  id: string
  version: number
  created_at: string
  updated_at: string
  custody: string
  job: string
  kind: HandoverKind
  from_party: string
  to_party: string
  location: string
  captured: string
  lat?: number
  lon?: number
  pin_at?: string
  mileage?: number
  fuel_pct?: number
  exterior?: string
  interior?: string
  damage?: string
  belongings?: string
  keys?: string
  note?: string
  verifier?: string
  verified_at?: string
  digest?: string
  exception?: string
  state: HandoverState
}
export type HandoverPacket = Pick<
  Handover,
  'id' | 'state' | 'kind' | 'location' | 'captured' | 'pin_at'
> & { digest: string }
export type HandoverSummary = Pick<
  Handover,
  | 'id'
  | 'kind'
  | 'location'
  | 'captured'
  | 'mileage'
  | 'fuel_pct'
  | 'exterior'
  | 'interior'
  | 'damage'
  | 'belongings'
  | 'keys'
  | 'state'
> & { digest: string; evidence: string[] }

export type HandoverFilters = {
  custody?: string
  job?: string
  verifier?: string
  exception?: string
  state?: string
}
export const HANDOVER_FILTERS = ['custody', 'job', 'verifier', 'exception', 'state']
export function handoverFiltersOf(q: Record<string, unknown>): HandoverFilters {
  const f: HandoverFilters = {}
  for (const k of ['custody', 'job', 'verifier', 'exception'] as const) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  if (q.state !== undefined) {
    if (!(HANDOVER_STATES as readonly string[]).includes(q.state as string)) throw new InvalidInput()
    f.state = q.state as string
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const handoverListing = (f: HandoverFilters) =>
  'handovers:' + JSON.stringify([f.custody, f.job, f.verifier, f.exception, f.state])

/** What the crew must have recorded before a packet can be sealed. */
export const CHECKLIST = [
  'mileage',
  'fuel_pct',
  'exterior',
  'interior',
  'damage',
  'belongings',
  'keys',
] as const
export const checklistGaps = (h: Record<string, unknown>) =>
  CHECKLIST.filter((k) => h[k] === null || h[k] === undefined)

/** The content a signature covers. Any change to it, evidence included, gives another digest. */
export function handoverDigest(h: Record<string, unknown>, evidence: string[]): string {
  const keys = [
    'id',
    'custody',
    'job',
    'kind',
    'from_party',
    'to_party',
    'location',
    'captured',
    'lat',
    'lon',
    'pin_at',
    'mileage',
    'fuel_pct',
    'exterior',
    'interior',
    'damage',
    'belongings',
    'keys',
    'note',
    'exception',
  ]
  // Instants are compared as instants, whatever precision they were written with.
  const body = keys.map((k) => {
    const v = h[k] ?? null
    return [
      k,
      (k === 'captured' || k === 'pin_at') && v !== null ? new Date(v as string).toISOString() : v,
    ]
  })
  return createHash('sha256')
    .update(JSON.stringify({ packet: body, evidence: [...evidence].sort() }))
    .digest('hex')
}

const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
const at = (v: unknown) => {
  if (typeof v !== 'string' || !isInstant(v)) throw new InvalidInput()
  return new Date(v).toISOString()
}
const degrees = (v: unknown, limit: number) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > limit) throw new InvalidInput()
  return Math.round(v * 1e6) / 1e6
}
const object = (body: unknown, allowed: string[]) => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !allowed.includes(k))) throw new InvalidInput()
  return b
}

export type SignHandover = { digest: string; proof: string }
export function signHandoverOf(body: unknown): SignHandover {
  const b = object(body, ['digest', 'proof'])
  if (typeof b.digest !== 'string' || !/^[0-9a-f]{64}$/.test(b.digest)) throw new InvalidInput()
  return { digest: b.digest, proof: id(b.proof) }
}

export type SubmitHandover = {
  evidence: string[]
  pin_at?: string
  lat?: number
  lon?: number
  exception?: string
}
export function submitHandoverOf(body: unknown): SubmitHandover {
  const b = object(body, ['evidence', 'pin_at', 'lat', 'lon', 'exception'])
  if (!Array.isArray(b.evidence) || b.evidence.length > 50) throw new InvalidInput()
  const evidence = b.evidence.map(id)
  if (new Set(evidence).size !== evidence.length) throw new InvalidInput()
  const v: SubmitHandover = { evidence }
  if ((b.lat === undefined) !== (b.lon === undefined)) throw new InvalidInput()
  if (b.lat !== undefined) {
    v.lat = degrees(b.lat, 90)
    v.lon = degrees(b.lon, 180)
  }
  if (b.pin_at !== undefined) v.pin_at = at(b.pin_at)
  if (b.exception !== undefined) v.exception = id(b.exception)
  return v
}

export type VerifyHandover = { decision: 'approve' | 'return'; reason?: string; exception?: string }
export function verifyHandoverOf(body: unknown): VerifyHandover {
  const b = object(body, ['decision', 'reason', 'exception'])
  if (b.decision !== 'approve' && b.decision !== 'return') throw new InvalidInput()
  const v: VerifyHandover = { decision: b.decision }
  if (b.reason !== undefined) {
    if (typeof b.reason !== 'string' || b.reason.trim().length < 1 || b.reason.trim().length > 2000)
      throw new InvalidInput()
    v.reason = b.reason.trim()
  }
  // A packet is only sent back for a stated reason.
  if (v.decision === 'return' && v.reason === undefined) throw new InvalidInput()
  if (b.exception !== undefined) v.exception = id(b.exception)
  return v
}

/** What a job's handover list shows of each packet. */
export type HandoverBrief = { id: string; kind: string; state: string; captured?: string }
export const jobHandoversListing = (job: string) => 'job-handovers:' + job
