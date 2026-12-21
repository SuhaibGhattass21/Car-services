export const FLEET_EVENT_KINDS = [
  'fuel',
  'maintenance',
  'breakdown',
  'registration',
  'insurance',
] as const
export type FleetEventKind = (typeof FLEET_EVENT_KINDS)[number]
/** Kinds that can carry a date for the next service, renewal or expiry. */
export const KINDS_WITH_NEXT_DUE: readonly string[] = ['maintenance', 'registration', 'insurance']
