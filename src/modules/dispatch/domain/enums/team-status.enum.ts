export const TEAM_STATUSES = ['available', 'busy', 'returning', 'unavailable'] as const
export type TeamStatus = (typeof TEAM_STATUSES)[number]
