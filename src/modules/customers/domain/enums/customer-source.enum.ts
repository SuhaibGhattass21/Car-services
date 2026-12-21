export const CUSTOMER_SOURCES = ['app', 'call_center', 'field'] as const
export type CustomerSource = (typeof CUSTOMER_SOURCES)[number]
