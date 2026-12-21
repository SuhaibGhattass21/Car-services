export const WORK_ORDER_STATES = [
  'pending',
  'authorized',
  'in_progress',
  'completed',
  'cancelled',
] as const
export type WorkOrderState = (typeof WORK_ORDER_STATES)[number]
