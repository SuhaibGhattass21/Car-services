export const APPOINTMENT_STATES = [
  'requested',
  'confirmed',
  'rescheduled',
  'cancelled',
  'completed',
] as const
export type AppointmentState = (typeof APPOINTMENT_STATES)[number]
