export const INTERACTION_VISIBILITIES = ['team', 'related'] as const
export type InteractionVisibility = (typeof INTERACTION_VISIBILITIES)[number]
