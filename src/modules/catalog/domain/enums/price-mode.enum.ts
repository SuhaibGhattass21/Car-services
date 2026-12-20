export const PRICE_MODES = ['fixed', 'range', 'review'] as const
export type PriceMode = (typeof PRICE_MODES)[number]
