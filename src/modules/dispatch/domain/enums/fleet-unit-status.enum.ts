export const FLEET_UNIT_STATUSES = ['available', 'busy', 'returning', 'maintenance'] as const
export type FleetUnitStatus = (typeof FLEET_UNIT_STATUSES)[number]
