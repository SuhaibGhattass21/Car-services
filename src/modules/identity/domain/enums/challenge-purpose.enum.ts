export const CHALLENGE_PURPOSES = [
  'contact',
  'login',
  'register',
  'dispatch',
  'quote',
  'step_up',
] as const
export type ChallengePurpose = (typeof CHALLENGE_PURPOSES)[number]
