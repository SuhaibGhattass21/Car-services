export const GRANT_SCOPES = ['own', 'assigned', 'department', 'related', 'organization'] as const
export type GrantScope = (typeof GRANT_SCOPES)[number]
