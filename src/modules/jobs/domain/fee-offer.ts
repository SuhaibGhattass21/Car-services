import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

export const MAX_CHARGES = 20
export const MAX_AMOUNT = 1_000_000_000_000
export const STATES = ['draft', 'approved', 'published', 'accepted', 'rejected', 'superseded']
export type FeeOffer = {
  id: string
  version: number
  created_at: string
  updated_at: string
  request: string
  revision: number
  purpose: 'initial' | 'transport'
  distance_km?: number
  fees: number
  deposit: number
  reason?: string
  policy: string
  proposed_by: string
  approved_by?: string
  accepted_by?: string
  accepted_at?: string
  challenge?: string
  state: string
}
export type Charge = { service?: string; description: string; amount: number }
export type OfferSummary = {
  id: string
  revision: number
  purpose: string
  fees: number
  deposit: number
  state: string
  version: number
  components: Charge[]
}
const KEYS = ['request', 'policy', 'proposed_by', 'approved_by', 'accepted_by', 'challenge'] as const
export type FeeOfferFilters = Partial<Record<(typeof KEYS)[number], string>> & { state?: string }
export const FEE_OFFER_FILTERS: string[] = [...KEYS, 'state']
export function feeOfferFiltersOf(q: Record<string, unknown>): FeeOfferFilters {
  const f: FeeOfferFilters = {}
  for (const k of KEYS)
    if (q[k] !== undefined) {
      if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
      f[k] = (q[k] as string).toLowerCase()
    }
  if (q.state !== undefined) {
    if (typeof q.state !== 'string' || !STATES.includes(q.state)) throw new InvalidInput()
    f.state = q.state
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const feeOfferListing = (f: FeeOfferFilters) =>
  'fee-offers:' + JSON.stringify([...KEYS, 'state'].map((k) => f[k as keyof FeeOfferFilters]))

const strict = (body: unknown, keys: string[]) => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !keys.includes(k))) throw new InvalidInput()
  return b
}
const text = (v: unknown, max: number) => {
  if (typeof v !== 'string' || v.trim().length < 1 || v.length > max) throw new InvalidInput()
  return v.trim()
}
const money = (v: unknown) => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > MAX_AMOUNT) throw new InvalidInput()
  return v
}
const revision = (v: unknown) => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 2_000_000) throw new InvalidInput()
  return v
}
export type Review =
  | { decision: 'return'; reason: string }
  | { decision: 'approve'; charges?: Charge[]; deposit?: number; reason?: string }
export function reviewOf(body: unknown): Review {
  const b = strict(body, ['decision', 'charges', 'deposit', 'reason'])
  if (b.decision === 'return') {
    if (b.charges !== undefined || b.deposit !== undefined) throw new InvalidInput()
    return { decision: 'return', reason: text(b.reason, 500) }
  }
  if (b.decision !== 'approve') throw new InvalidInput()
  const r: Review = { decision: 'approve' }
  if (b.charges !== undefined) {
    if (!Array.isArray(b.charges) || b.charges.length < 1 || b.charges.length > MAX_CHARGES)
      throw new InvalidInput()
    r.charges = b.charges.map((c) => {
      const o = strict(c, ['service', 'description', 'amount'])
      const x: Charge = { description: text(o.description, 200), amount: money(o.amount) }
      if (o.service !== undefined) {
        if (typeof o.service !== 'string' || !isUuid(o.service)) throw new InvalidInput()
        x.service = o.service.toLowerCase()
      }
      return x
    })
  }
  if (b.deposit !== undefined) r.deposit = money(b.deposit)
  if (b.reason !== undefined) r.reason = text(b.reason, 500)
  return r
}
export function acceptOf(body: unknown) {
  const b = strict(body, ['challenge_id', 'code', 'revision'])
  const a: { revision: number; challenge?: string; code?: string } = { revision: revision(b.revision) }
  if ((b.challenge_id === undefined) !== (b.code === undefined)) throw new InvalidInput()
  if (b.challenge_id !== undefined) {
    if (typeof b.challenge_id !== 'string' || !isUuid(b.challenge_id)) throw new InvalidInput()
    if (typeof b.code !== 'string' || b.code.length < 1 || b.code.length > 20) throw new InvalidInput()
    a.challenge = b.challenge_id.toLowerCase()
    a.code = b.code
  }
  return a
}
export function declineOf(body: unknown) {
  const b = strict(body, ['revision', 'reason'])
  const d: { revision: number; reason?: string } = { revision: revision(b.revision) }
  if (b.reason !== undefined) d.reason = text(b.reason, 500)
  return d
}
