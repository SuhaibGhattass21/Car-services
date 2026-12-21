import type { Receipt } from '../../../../shared/receipt'
import { type Page } from '../../../../shared/paging'
import {
  type Appointment,
  type AppointmentFilters,
  type Confirmation,
  type Reschedule,
} from '../../domain/rules/appointment.rules'

/** Which appointments a staff member reaches: all, or those assigned to them or on tasks their department or they hold. */
export type AppointmentReach = { all: boolean; department: boolean; assigned: boolean }
export type AppointmentRefusal =
  | 'conflict'
  | 'not_found'
  | 'stale'
  | 'invalid_state'
  | 'request_closed'
  | 'past'
  | 'too_far'
  | 'no_staff'
  | 'no_capacity'
  | 'not_yet'
  | 'cutoff'
export type AppointmentOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: AppointmentRefusal }
export type Who = { principal: string; byCustomer: boolean; reach: AppointmentReach }
export interface AppointmentPort {
  list(
    p: Page & { limit: number },
    f: AppointmentFilters,
    self: string,
    r: AppointmentReach,
  ): Promise<(Appointment & { mark: string })[]>
  find(id: string, self: string, r: AppointmentReach): Promise<Appointment | null>
  confirm(i: {
    id: string
    value: Confirmation
    version: number
    key: string
    requestHash: string
    who: Who
    correlation: string
  }): Promise<AppointmentOutcome>
  complete(i: {
    id: string
    version: number
    key: string
    requestHash: string
    who: Who
    correlation: string
  }): Promise<AppointmentOutcome>
  reschedule(i: {
    id: string
    value: Reschedule
    version: number
    key: string
    requestHash: string
    who: Who
    correlation: string
  }): Promise<AppointmentOutcome>
}
