export const TRAINING_STATES = ['assigned', 'completed', 'verified', 'expired'] as const
export type TrainingState = (typeof TRAINING_STATES)[number]
