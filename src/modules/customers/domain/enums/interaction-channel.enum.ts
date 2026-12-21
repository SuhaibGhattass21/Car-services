export const INTERACTION_CHANNELS = ['phone', 'app', 'whatsapp'] as const
export type InteractionChannel = (typeof INTERACTION_CHANNELS)[number]
