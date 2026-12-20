export const ANSWER_STATUSES = ['answered', 'unknown', 'na'] as const
export type AnswerStatus = (typeof ANSWER_STATUSES)[number]
