export const DISPATCH_STATES = [
  'assigned',
  'accepted',
  'arrived',
  'completed',
  'failed',
  'cancelled',
] as const
export type DispatchState = (typeof DISPATCH_STATES)[number]
/** A dispatch in one of these states still holds its people and unit. */
export const LIVE_DISPATCH_STATES = ['assigned', 'accepted', 'arrived'] as const
