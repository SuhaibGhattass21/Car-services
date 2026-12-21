export const TRACKING_STATES = ['active', 'interrupted', 'ended'] as const
export type TrackingState = (typeof TRACKING_STATES)[number]
