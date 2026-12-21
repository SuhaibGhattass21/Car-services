export const TRIAGE_ANSWERS = ['yes', 'no', 'unknown', 'na'] as const
export type TriageAnswer = (typeof TRIAGE_ANSWERS)[number]
