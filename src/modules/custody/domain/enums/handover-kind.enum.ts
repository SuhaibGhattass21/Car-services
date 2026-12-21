export const HANDOVER_KINDS = ['pickup', 'workshop', 'partner', 'internal', 'return'] as const
export type HandoverKind = (typeof HANDOVER_KINDS)[number]
