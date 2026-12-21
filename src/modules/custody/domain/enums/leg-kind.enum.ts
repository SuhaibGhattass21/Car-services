export const LEG_KINDS = ['pickup', 'transfer', 'delivery'] as const
export type LegKind = (typeof LEG_KINDS)[number]
