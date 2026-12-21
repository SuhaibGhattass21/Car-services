export const TRIAGE_PREFERENCES = ['onsite', 'tow', 'unknown', 'na'] as const
export type TriagePreference = (typeof TRIAGE_PREFERENCES)[number]
