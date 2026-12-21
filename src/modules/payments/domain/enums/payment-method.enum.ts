export const PAYMENT_METHODS = ['cash', 'instapay'] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]
