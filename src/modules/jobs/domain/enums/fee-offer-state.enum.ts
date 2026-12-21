export const FEE_OFFER_STATES = [
  'draft',
  'approved',
  'published',
  'accepted',
  'rejected',
  'superseded',
] as const
export type FeeOfferState = (typeof FEE_OFFER_STATES)[number]
