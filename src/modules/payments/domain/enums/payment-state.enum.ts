export const PAYMENT_STATES = ['pending', 'verified', 'rejected'] as const
export type PaymentState = (typeof PAYMENT_STATES)[number]
