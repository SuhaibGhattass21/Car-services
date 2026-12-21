export const REQUEST_PRIORITIES = ['emergency', 'scheduled'] as const
export type RequestPriority = (typeof REQUEST_PRIORITIES)[number]
