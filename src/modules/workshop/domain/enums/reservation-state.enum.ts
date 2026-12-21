export const RESERVATION_STATES = ['booked', 'released', 'cancelled'] as const
export type ReservationState = (typeof RESERVATION_STATES)[number]
