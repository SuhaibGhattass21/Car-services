export const LEG_STATES = [
  'planned',
  'authorized',
  'moving',
  'arrived',
  'completed',
  'cancelled',
] as const
export type LegState = (typeof LEG_STATES)[number]
