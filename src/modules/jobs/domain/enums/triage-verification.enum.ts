export const TRIAGE_VERIFICATIONS = ['unassessed', 'required', 'complete', 'unneeded'] as const
export type TriageVerification = (typeof TRIAGE_VERIFICATIONS)[number]
