export const HANDOVER_STATES = ['draft', 'pending', 'verified', 'returned'] as const
export type HandoverState = (typeof HANDOVER_STATES)[number]
/** A handover in one of these states is still being worked on. */
export const OPEN_HANDOVER_STATES = ['draft', 'pending'] as const
