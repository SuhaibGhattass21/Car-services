import type { Receipt } from '../../../../shared/receipt'
import { type NewAppointment } from '../../domain/rules/appointment.rules'
import type { RequestReach } from './request.port'

export type RequestAppointmentRefusal =
  'conflict' | 'not_found' | 'stale' | 'request_closed' | 'exists' | 'past' | 'too_far'
export type RequestAppointmentOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: RequestAppointmentRefusal }
export interface RequestAppointmentRecorderPort {
  record(i: {
    request: string
    version: number
    value: NewAppointment
    principal: string
    byCustomer: boolean
    reach: RequestReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<RequestAppointmentOutcome>
}
