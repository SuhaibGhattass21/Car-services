/**
 * Pricing of a quotation from a price policy, in whole EGP minor units.
 * The company fee is max(M, F + R × B) where B is the cost of the eligible lines. The fee never counts
 * toward its own basis, so `fee` lines are never eligible. A line total is quantity × selling price plus the
 * separately charged fee, less its allocated discount. The quotation total is the sum of line totals.
 * Everything is integer arithmetic: quantity has four decimals and the rate eight.
 */
export const ROUNDING_METHODS = ['half_up', 'half_even', 'floor', 'ceil'] as const
export type RoundingMethod = (typeof ROUNDING_METHODS)[number]
export type PricingPolicy = {
  fixed: bigint
  minimum: bigint
  rate: bigint // scale 8
  eligible: string[]
  rounding: RoundingMethod
}
export type PricedLineInput = {
  kind: string
  qty: bigint // scale 4
  cost: bigint
  selling: bigint
  discount: bigint
  fee: bigint
}
export type Priced = {
  lines: { total: bigint }[]
  costBasis: bigint
  companyFee: bigint
  discount: bigint
  total: bigint
}

/** Reads a stored policy, or null when it is not a price policy this service can apply. */
export function pricingPolicyOf(values: unknown): PricingPolicy | null | 'rounding' {
  if (typeof values !== 'object' || values === null) return null
  const v = values as Record<string, unknown>
  if (
    !Number.isInteger(v.fixed_minor) ||
    !Number.isInteger(v.minimum_minor) ||
    typeof v.rate !== 'number' ||
    !Array.isArray(v.eligible_components)
  )
    return null
  if (!(ROUNDING_METHODS as readonly string[]).includes(v.rounding_method as string)) return 'rounding'
  return {
    fixed: BigInt(v.fixed_minor as number),
    minimum: BigInt(v.minimum_minor as number),
    rate: BigInt(Math.round(v.rate * 1e8)),
    eligible: (v.eligible_components as unknown[]).map(String),
    rounding: v.rounding_method as RoundingMethod,
  }
}

/** n / d rounded by the policy's method, for non-negative n and positive d. */
export function divide(n: bigint, d: bigint, how: RoundingMethod): bigint {
  const q = n / d,
    r = n % d
  if (r === 0n) return q
  if (how === 'floor') return q
  if (how === 'ceil') return q + 1n
  const twice = r * 2n
  if (twice > d) return q + 1n
  if (twice < d) return q
  return how === 'half_up' || q % 2n === 1n ? q + 1n : q
}

export function priceQuote(p: PricingPolicy, lines: PricedLineInput[]): Priced {
  let basis = 0n,
    discount = 0n,
    total = 0n
  const out = lines.map((l) => {
    const base = divide(l.qty * l.selling, 10_000n, p.rounding)
    const t = base + l.fee - l.discount
    if (p.eligible.includes(l.kind) && l.kind !== 'fee')
      basis += divide(l.qty * l.cost, 10_000n, p.rounding)
    discount += l.discount
    total += t
    return { total: t }
  })
  const fee = p.fixed + divide(basis * p.rate, 100_000_000n, p.rounding)
  return {
    lines: out,
    costBasis: basis,
    companyFee: fee > p.minimum ? fee : p.minimum,
    discount,
    total,
  }
}
