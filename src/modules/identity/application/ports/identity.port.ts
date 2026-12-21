import type { NewIdentity } from '../../domain/rules/identity.rules'
import type { Receipt } from '../../../../shared/receipt'

export type IdentityOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome: 'conflict' | 'duplicate' | 'not_found' | 'stale' | 'invalid_state' | 'self_disable'
    }
export interface Identities {
  create(i: {
    value: NewIdentity
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    invitation: { digest: string; expires: Date }
    deliver: () => Promise<void>
    actor: string
    correlation: string
  }): Promise<IdentityOutcome>
  disable(i: {
    id: string
    version: number
    reason: string
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<IdentityOutcome>
}
