export const RESOURCE_KINDS = ['bay', 'technician', 'equipment'] as const
export type ResourceKind = (typeof RESOURCE_KINDS)[number]
