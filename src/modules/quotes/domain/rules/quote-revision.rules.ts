/** A quotation as the revision list shows it. No cost, price or fee is part of it. */
export type QuoteRevision = {
  id: string
  ref: string
  revision: number
  kind: string
  state: string
  expires: string
}
/** Cursors are bound to the job whose revisions they page through. */
export const quoteRevisionListing = (job: string) => 'quote-revisions:' + job
