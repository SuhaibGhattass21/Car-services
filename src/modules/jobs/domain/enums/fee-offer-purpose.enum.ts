export const FEE_OFFER_PURPOSES = ['initial', 'transport'] as const
export type FeeOfferPurpose = (typeof FEE_OFFER_PURPOSES)[number]
