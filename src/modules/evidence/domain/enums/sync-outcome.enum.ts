export const SYNC_OUTCOMES = ['applied', 'conflict', 'rejected'] as const
export type SyncOutcome = (typeof SYNC_OUTCOMES)[number]
