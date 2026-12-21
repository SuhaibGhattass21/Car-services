export const PRINCIPAL_KINDS = ['customer', 'staff', 'contractor'] as const
export type PrincipalKind = (typeof PRINCIPAL_KINDS)[number]
