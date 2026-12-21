export const REQUEST_STATES = [
  'submitted',
  'review',
  'fees',
  'held',
  'confirmed',
  'declined',
  'cancelled',
] as const
export type RequestState = (typeof REQUEST_STATES)[number]
