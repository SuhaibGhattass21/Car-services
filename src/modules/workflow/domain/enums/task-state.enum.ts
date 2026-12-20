export const TASK_STATES = [
  'queued',
  'claimed',
  'submitted',
  'approved',
  'returned',
  'cancelled',
] as const
export type TaskState = (typeof TASK_STATES)[number]
