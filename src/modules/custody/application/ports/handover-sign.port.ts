import type { Receipt } from '../../../../shared/receipt'
import type { SignHandover } from '../../domain/rules/handover.rules'
import type { HandoverWho } from './handover-read.port'

export type SignHandoverRefusal =
  | 'conflict'
  | 'not_found'
  | 'not_pending'
  | 'changed_packet'
  | 'invalid_proof'
  | 'already_signed'
  | 'not_authorized'
export type SignHandoverOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: SignHandoverRefusal }
export interface HandoverSignPort {
  sign(i: {
    id: string
    value: SignHandover
    principal: string
    kind: 'customer' | 'staff' | 'contractor'
    who: HandoverWho
    key: string
    requestHash: string
    correlation: string
  }): Promise<SignHandoverOutcome>
}
