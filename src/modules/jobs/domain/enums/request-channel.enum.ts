export const REQUEST_CHANNELS = ['app', 'call_center', 'internal'] as const
export type RequestChannel = (typeof REQUEST_CHANNELS)[number]
