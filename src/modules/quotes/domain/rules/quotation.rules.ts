import { createHash } from 'node:crypto'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'
import { MAX_MINOR } from './quote.rules'

export const QUOTATION_STATES = [
  'draft',
  'review',
  'approved',
  'published',
  'accepted',
  'declined',
  'expired',
  'invalidated',
]
/** States in which a quotation still stands and can be invalidated or expire. */
export const PENDING_STATES = ['draft', 'review', 'approved', 'published']

export type QuotationFilter = {
  job?: string
  previous?: string
  policy?: string
  offer?: string
  state?: string
}
export const FILTER_NAMES = ['job', 'previous', 'policy', 'offer', 'state']
/** Reads the filters of the list. Ids must be uuids and the state a known state. */
export function quotationFilterOf(q: Record<string, unknown>): QuotationFilter {
  const f: QuotationFilter = {}
  for (const k of ['job', 'previous', 'policy', 'offer'] as const) {
    const v = q[k]
    if (v === undefined) continue
    if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
    f[k] = v.toLowerCase()
  }
  if (q.state !== undefined) {
    if (typeof q.state !== 'string' || !QUOTATION_STATES.includes(q.state)) throw new InvalidInput()
    f.state = q.state
  }
  return f
}
/** Cursors are bound to the filters they were made under. */
export const quotationListing = (f: QuotationFilter) =>
  'quotations:' + JSON.stringify([f.job, f.previous, f.policy, f.offer, f.state])

export type QuotationRecord = {
  id: string
  version: number
  ref: string
  job: string
  revision: number
  previous: string | null
  kind: string
  policy: string
  offer: string | null
  expires: string
  issued: string | null
  terms: string
  currency: string
  cost_basis: number
  fixed: number
  rate: string
  minimum: number
  company_fee: number
  discount: number
  total: number
  deposit: number
  digest: string | null
  state: string
}

const strict = (raw: unknown, keys: string[]) => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new InvalidInput()
  const o = raw as Record<string, unknown>
  if (Object.keys(o).some((k) => !keys.includes(k))) throw new InvalidInput()
  return o
}
const reason = (v: unknown, required: boolean) => {
  if (v === undefined) {
    if (required) throw new InvalidInput()
    return undefined
  }
  if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > 1000) throw new InvalidInput()
  return v.trim()
}
const revisionOf = (v: unknown) => {
  if (!Number.isInteger(v) || (v as number) < 1 || (v as number) > 1_000_000) throw new InvalidInput()
  return v as number
}

export type StaffAction =
  | { type: 'submit' }
  | { type: 'review'; decision: 'approve' | 'return'; reason?: string }
  | { type: 'publish' }
  | { type: 'discount'; amount: number; reason: string }
  | { type: 'expire' }
  | { type: 'invalidate'; reason: string }

/** The bodies of the staff actions. Actions without a body accept nothing, or an empty object. */
export function staffActionOf(type: StaffAction['type'], body: unknown): StaffAction {
  if (type === 'submit' || type === 'publish' || type === 'expire') {
    if (body !== undefined && body !== null) strict(body, [])
    return { type }
  }
  if (type === 'invalidate') {
    const o = strict(body, ['reason'])
    return { type, reason: reason(o.reason, true)! }
  }
  if (type === 'discount') {
    const o = strict(body, ['amount', 'reason'])
    if (!Number.isInteger(o.amount) || (o.amount as number) < 1 || (o.amount as number) > MAX_MINOR)
      throw new InvalidInput()
    return { type, amount: o.amount as number, reason: reason(o.reason, true)! }
  }
  const o = strict(body, ['decision', 'reason'])
  if (o.decision !== 'approve' && o.decision !== 'return') throw new InvalidInput()
  // A returned draft must say what to fix.
  return { type: 'review', decision: o.decision, reason: reason(o.reason, o.decision === 'return') }
}

export type Accept = { revision: number; digest: string; challenge: string; code: string }
export function acceptOf(body: unknown): Accept {
  const o = strict(body, ['revision', 'digest', 'challenge_id', 'code'])
  if (typeof o.digest !== 'string' || !/^[0-9a-f]{64}$/.test(o.digest)) throw new InvalidInput()
  if (typeof o.challenge_id !== 'string' || !isUuid(o.challenge_id)) throw new InvalidInput()
  if (typeof o.code !== 'string' || !/^\d{6}$/.test(o.code)) throw new InvalidInput()
  return {
    revision: revisionOf(o.revision),
    digest: o.digest,
    challenge: o.challenge_id.toLowerCase(),
    code: o.code,
  }
}
export type Decline = { revision: number; reason?: string }
export function declineOf(body: unknown): Decline {
  const o = strict(body, ['revision', 'reason'])
  return { revision: revisionOf(o.revision), reason: reason(o.reason, false) }
}

export type FrozenLine = Record<string, unknown>
/** The digest binds the customer's code to exactly these figures, terms and lines. */
export function digestOf(
  q: Omit<QuotationRecord, 'digest' | 'version' | 'state' | 'issued'>,
  lines: FrozenLine[],
) {
  return createHash('sha256').update(JSON.stringify({ q, lines })).digest('hex')
}
