import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

export type PurchaseLine = {
  id: string
  version: number
  created_at: string
  updated_at: string
  purchase: string
  quote_line?: string
  description: string
  qty: number
  unit: string
  cost: number
}
export const LINE_FILTERS = ['purchase', 'quote_line']
export type PurchaseLineFilters = Partial<Record<'purchase' | 'quote_line', string>>
export function purchaseLineFiltersOf(q: Record<string, unknown>): PurchaseLineFilters {
  const f: PurchaseLineFilters = {}
  for (const k of LINE_FILTERS as ('purchase' | 'quote_line')[]) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const purchaseLineListing = (f: PurchaseLineFilters) =>
  'purchase-lines:' + JSON.stringify([f.purchase, f.quote_line])

export type Balance = { received: number; issued: number; returned: number; available: number }

export const MOVEMENT_KINDS = ['receive', 'issue', 'return', 'replacement', 'reverse_issue'] as const
export type NewMovement = {
  kind: (typeof MOVEMENT_KINDS)[number]
  qty: bigint // scale 4
  work?: string
  source: string
  destination: string
  original?: string
  reason?: string
  evidence: string[]
}
const text = (v: unknown, max = 4000) => {
  if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > max) throw new InvalidInput()
  return v.trim()
}
const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
/** Quantity is positive with at most four decimals; it is kept as whole ten-thousandths. */
function quantity(v: unknown) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 1_000_000) throw new InvalidInput()
  const scaled = Math.round(v * 1e4)
  if (scaled < 1 || Math.abs(scaled / 1e4 - v) > 1e-9) throw new InvalidInput()
  return BigInt(scaled)
}
export function newMovementOf(body: unknown): NewMovement {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (
    Object.keys(b).some(
      (k) =>
        !['kind', 'qty', 'work', 'source', 'destination', 'original', 'reason', 'evidence'].includes(k),
    )
  )
    throw new InvalidInput()
  if (!(MOVEMENT_KINDS as readonly string[]).includes(b.kind as string)) throw new InvalidInput()
  const kind = b.kind as NewMovement['kind']
  const v: NewMovement = {
    kind,
    qty: quantity(b.qty),
    source: text(b.source, 500),
    destination: text(b.destination, 500),
    evidence: [],
  }
  // Only an issue names the work it goes to. A replacement or a reversal names the movement it answers.
  if (b.work !== undefined) {
    if (kind !== 'issue') throw new InvalidInput()
    v.work = id(b.work)
  }
  const needsOriginal = kind === 'replacement' || kind === 'reverse_issue'
  if (needsOriginal !== (b.original !== undefined)) throw new InvalidInput()
  if (b.original !== undefined) v.original = id(b.original)
  const needsReason = kind === 'return' || kind === 'reverse_issue'
  if (needsReason && b.reason === undefined) throw new InvalidInput()
  if (b.reason !== undefined) v.reason = text(b.reason, 1000)
  if (b.evidence !== undefined) {
    if (!Array.isArray(b.evidence) || b.evidence.length > 20) throw new InvalidInput()
    v.evidence = [...new Set(b.evidence.map(id))]
  }
  return v
}
