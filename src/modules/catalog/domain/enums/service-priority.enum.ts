export const SERVICE_PRIORITIES = ['emergency', 'scheduled', 'either'] as const
export type ServicePriority = (typeof SERVICE_PRIORITIES)[number]
