export const PRINCIPAL_STATES = ['pending', 'active', 'suspended', 'closed'] as const
export type PrincipalState = (typeof PRINCIPAL_STATES)[number]
