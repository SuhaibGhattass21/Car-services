/** A validated diagnosis priced as labor, in EGP minor units. Parts are priced from supplier offers. */
export type Estimate = { id: string; work: string; labor: number; state: string }
/** Cursors are bound to the job whose estimates they page through. */
export const estimateListing = (job: string) => 'estimates:' + job
