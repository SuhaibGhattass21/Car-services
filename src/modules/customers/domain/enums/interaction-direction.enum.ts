export const INTERACTION_DIRECTIONS = ['inbound', 'outbound'] as const
export type InteractionDirection = (typeof INTERACTION_DIRECTIONS)[number]
