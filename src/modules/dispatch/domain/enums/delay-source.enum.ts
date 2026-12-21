export const DELAY_SOURCES = ['customer', 'company', 'provider', 'other'] as const
export type DelaySource = (typeof DELAY_SOURCES)[number]
