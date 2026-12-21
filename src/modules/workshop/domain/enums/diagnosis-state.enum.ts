export const DIAGNOSIS_STATES = ['draft', 'submitted', 'validated', 'returned', 'reassigned'] as const
export type DiagnosisState = (typeof DIAGNOSIS_STATES)[number]
/** A diagnosis in one of these states is still being worked on, so a work order has at most one of them. */
export const OPEN_DIAGNOSIS_STATES = ['draft', 'submitted', 'returned'] as const
