import type { Receipt } from '../../../../shared/receipt'
import type { ContactVerification } from '../../domain/rules/request-contact.rules'
import type { RequestReach } from './request.port'

export type VerifyContactRefusal =
  | 'conflict'
  | 'not_found'
  | 'stale'
  | 'wrong_state'
  | 'already_verified'
  | 'manual_not_allowed'
  | 'otp_not_proven'
export type VerifyContactOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: VerifyContactRefusal }
export interface VerifyContactPort {
  verify(i: {
    request: string
    version: number
    value: ContactVerification
    principal: string
    reach: RequestReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<VerifyContactOutcome>
}
