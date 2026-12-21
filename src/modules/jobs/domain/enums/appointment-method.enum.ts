export const APPOINTMENT_METHODS = ['pickup', 'dropoff', 'onsite'] as const
export type AppointmentMethod = (typeof APPOINTMENT_METHODS)[number]
