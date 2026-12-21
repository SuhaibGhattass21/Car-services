export const SHIFT_STATES = ['planned', 'active', 'completed', 'cancelled'] as const
export type ShiftState = (typeof SHIFT_STATES)[number]
