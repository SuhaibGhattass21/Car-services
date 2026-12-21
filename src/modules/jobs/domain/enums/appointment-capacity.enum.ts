export const APPOINTMENT_CAPACITIES = ['pending', 'available', 'unavailable'] as const
export type AppointmentCapacity = (typeof APPOINTMENT_CAPACITIES)[number]
