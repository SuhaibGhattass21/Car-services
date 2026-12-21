import type { Receipt } from '../../../../shared/receipt'
import { type NewEmergency } from '../../domain/rules/emergency.rules'

export type EmergencyRefusal =
  'conflict' | 'busy' | 'invalid_service' | 'invalid_reference' | 'not_found' | 'stale' | 'invalid_asset'
export type Created = { id: string; version: number; challenge_id: string; ref: string }
export type Resent = { challenge_id: string; expires_at: string }
export type EmergencyOutcome<T> =
  { outcome: 'done'; result: T } | { outcome: 'replay'; receipt: T } | { outcome: EmergencyRefusal }
export type ContactOutcome = { status: 'verified'; request: string } | { status: 'invalid' | 'replay' }
export interface EmergencyPort {
  allowed(phone: string): Promise<boolean>
  create(i: {
    value: NewEmergency
    id: string
    challenge: string
    digest: string
    expires: Date
    deliver: (phone: string) => Promise<void>
    key: string
    requestHash: string
    correlation: string
  }): Promise<EmergencyOutcome<Created>>
  contact(i: {
    request: string
    challenge: string
    matches: (id: string, stored: string) => boolean
    key: string
    requestHash: string
    correlation: string
  }): Promise<ContactOutcome>
  resend(i: {
    request: string
    phone: string
    challenge: string
    digest: string
    expires: Date
    deliver: (phone: string) => Promise<void>
    key: string
    requestHash: string
    correlation: string
  }): Promise<EmergencyOutcome<Resent>>
  evidence(i: {
    request: string
    assets: string[]
    version: number
    key: string
    requestHash: string
    correlation: string
  }): Promise<EmergencyOutcome<Receipt>>
}
