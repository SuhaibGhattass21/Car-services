/** What the store reads about a request before it becomes a job. */
export type ConversionFacts = {
  state: string
  verified: boolean
  offer: { state: string; deposit: number } | null
  verifiedPaid: number
  items: number
}
/** The reasons conversion cannot happen yet. Empty means every gate is satisfied. */
export function blockersOf(f: ConversionFacts): string[] {
  // A request that was declined or cancelled never converts.
  if (f.state === 'declined' || f.state === 'cancelled') return ['request_closed']
  const out: string[] = []
  if (f.state !== 'fees' && f.state !== 'held') out.push('not_accepted')
  if (!f.verified) out.push('contact_unverified')
  if (f.items < 1) out.push('no_services')
  if (!f.offer || f.offer.state !== 'accepted') out.push('offer_not_accepted')
  else if (f.offer.deposit > f.verifiedPaid) out.push('deposit_unverified')
  return out
}
