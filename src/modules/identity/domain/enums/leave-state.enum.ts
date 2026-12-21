export const LEAVE_STATES = ['pending', 'approved', 'rejected', 'cancelled'] as const
export type LeaveState = (typeof LEAVE_STATES)[number]
