import { type Attendance, type AttendanceFilters } from '../../domain/rules/attendance.rules'
import { type Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'

/** Which attendance a caller may read: all, their department's, their direct reports', or their own. */
export type Reach = { all: boolean; department: boolean; reports: boolean; own: boolean }
export type AttendanceOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | { outcome: 'conflict' | 'not_found' | 'stale' | 'invalid_state' | 'self_review' }
export interface AttendanceBook {
  list(
    p: Page & { limit: number },
    f: AttendanceFilters,
    self: string,
    r: Reach,
  ): Promise<(Attendance & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<Attendance | null>
  own(p: Page & { limit: number }, self: string): Promise<(OwnAttendance & { mark: string })[]>
  checkOut(i: Write): Promise<AttendanceOutcome>
  correct(i: Write & { check_in: string; check_out: string; reason: string }): Promise<AttendanceOutcome>
  review(i: Write & { decision: 'approve' | 'return'; reason?: string }): Promise<AttendanceOutcome>
}
/** What an employee sees of their own intervals. It carries no version: read the record to close it. */
export type OwnAttendance = Pick<Attendance, 'id' | 'shift' | 'check_in' | 'check_out' | 'state'>
export type Write = {
  id: string
  version: number
  key: string
  requestHash: string
  actor: string
  correlation: string
}
