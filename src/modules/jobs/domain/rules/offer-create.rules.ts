import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'
import { FEE_OFFER_PURPOSES, type FeeOfferPurpose } from '../enums/fee-offer-purpose.enum'
import { MAX_AMOUNT, MAX_CHARGES, type Charge } from './fee-offer.rules'

export type NewOffer = {
  purpose: FeeOfferPurpose
  distance_km?: number
  charges: Charge[]
  /** The sum of the charges, EGP minor units. */
  fees: number
  deposit: number
  policy: string
}
const KEYS = ['purpose', 'distance_km', 'fees', 'deposit', 'policy']
const money = (v: unknown) => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > MAX_AMOUNT) throw new InvalidInput()
  return v
}
/** Operations proposes the next fee offer: every charge is disclosed, and the fees are their sum. */
export function newOfferOf(body: unknown): NewOffer {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (Object.keys(b).some((k) => !KEYS.includes(k))) throw new InvalidInput()
  if (!(FEE_OFFER_PURPOSES as readonly string[]).includes(b.purpose as string)) throw new InvalidInput()
  if (!Array.isArray(b.fees) || b.fees.length < 1 || b.fees.length > MAX_CHARGES)
    throw new InvalidInput()
  const charges = b.fees.map((c: unknown) => {
    if (typeof c !== 'object' || c === null || Array.isArray(c)) throw new InvalidInput()
    const o = c as Record<string, unknown>
    if (Object.keys(o).some((k) => !['service', 'description', 'amount'].includes(k)))
      throw new InvalidInput()
    if (
      typeof o.description !== 'string' ||
      o.description.trim().length < 1 ||
      o.description.length > 200
    )
      throw new InvalidInput()
    const x: Charge = { description: o.description.trim(), amount: money(o.amount) }
    if (o.service !== undefined) {
      if (typeof o.service !== 'string' || !isUuid(o.service)) throw new InvalidInput()
      x.service = o.service.toLowerCase()
    }
    return x
  })
  if (typeof b.policy !== 'string' || !isUuid(b.policy)) throw new InvalidInput()
  const v: NewOffer = {
    purpose: b.purpose as FeeOfferPurpose,
    charges,
    fees: charges.reduce((n, c) => n + c.amount, 0),
    deposit: money(b.deposit),
    policy: b.policy.toLowerCase(),
  }
  if (v.fees > MAX_AMOUNT) throw new InvalidInput()
  if (b.distance_km !== undefined) {
    if (typeof b.distance_km !== 'number' || !Number.isFinite(b.distance_km) || b.distance_km < 0)
      throw new InvalidInput()
    if (b.distance_km >= 1e11) throw new InvalidInput()
    v.distance_km = b.distance_km
  }
  return v
}
