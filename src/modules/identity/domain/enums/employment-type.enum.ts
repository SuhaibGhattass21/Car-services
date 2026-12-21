export const EMPLOYMENT_TYPES = ['employee', 'contractor'] as const
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number]
