export const QUESTION_KINDS = [
  'text',
  'number',
  'choice',
  'boolean',
  'photo',
  'date',
  'location',
] as const
export type QuestionKind = (typeof QUESTION_KINDS)[number]
