export const TRAINING_CATEGORIES = ['onboarding', 'training', 'certificate', 'qualification'] as const
export type TrainingCategory = (typeof TRAINING_CATEGORIES)[number]
