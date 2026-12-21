export const CUSTODY_STATES = ['pending', 'held', 'returned'] as const
export type CustodyState = (typeof CUSTODY_STATES)[number]
