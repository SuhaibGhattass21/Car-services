import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'
import { MAX_PAYMENT } from './payment-create.rules'

export const MAX_ALLOCATIONS = 50
/** One slice of a payment: exactly one target, and an amount in EGP minor units. */
export type AllocationInput =
  | { component: string; amount: number }
  | { invoice_line: string; amount: number }
  | { quote: string; amount: number }
const TARGETS = ['component', 'invoice_line', 'quote'] as const
export function allocationsOf(v: unknown): AllocationInput[] {
  if (!Array.isArray(v) || v.length < 1 || v.length > MAX_ALLOCATIONS) throw new InvalidInput()
  const seen = new Set<string>()
  return v.map((a: unknown) => {
    if (typeof a !== 'object' || a === null || Array.isArray(a)) throw new InvalidInput()
    const o = a as Record<string, unknown>
    if (Object.keys(o).some((k) => k !== 'amount' && !(TARGETS as readonly string[]).includes(k)))
      throw new InvalidInput()
    const named = TARGETS.filter((t) => o[t] !== undefined)
    if (named.length !== 1) throw new InvalidInput()
    const t = named[0]
    if (typeof o[t] !== 'string' || !isUuid(o[t] as string)) throw new InvalidInput()
    if (
      typeof o.amount !== 'number' ||
      !Number.isInteger(o.amount) ||
      o.amount < 1 ||
      o.amount > MAX_PAYMENT
    )
      throw new InvalidInput()
    const target = (o[t] as string).toLowerCase()
    // The same target twice in one request is one slice split in two. Say it once.
    if (seen.has(t + target)) throw new InvalidInput()
    seen.add(t + target)
    return { [t]: target, amount: o.amount } as AllocationInput
  })
}
export const targetOf = (a: AllocationInput): [(typeof TARGETS)[number], string] =>
  'component' in a
    ? ['component', a.component]
    : 'invoice_line' in a
      ? ['invoice_line', a.invoice_line]
      : ['quote', a.quote]
