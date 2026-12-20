export const POLICY_STATES = ['draft', 'approved', 'retired'] as const
export type PolicyState = (typeof POLICY_STATES)[number]
