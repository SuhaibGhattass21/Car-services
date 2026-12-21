export const JOB_STATES = ['confirmed', 'active', 'ready', 'released', 'closed', 'terminated'] as const
export type JobState = (typeof JOB_STATES)[number]
