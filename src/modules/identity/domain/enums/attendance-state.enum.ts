export const ATTENDANCE_STATES = ['open', 'submitted', 'approved', 'returned'] as const
export type AttendanceState = (typeof ATTENDANCE_STATES)[number]
