/** One supplier's offer for a part requested on the job. The cost is the supplier's price, with no margin. */
export type SourcingOffer = {
  id: string
  part: string
  provider: string
  cost: number
  available: number
  valid_until?: string
}
/** Cursors are bound to the job whose offers they page through. */
export const sourcingListing = (job: string) => 'sourcing:' + job
