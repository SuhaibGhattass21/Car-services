import type { Receipt } from '../../../../shared/receipt'
import type { Deletion, DeletionRequest } from '../../domain/rules/deletion.rules'

export type DeletionOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: 'conflict' | 'pending' | 'no_customer' }
export interface DeletionPort {
  current(principal: string): Promise<Deletion | null>
  request(i: {
    value: DeletionRequest
    id: string
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<DeletionOutcome>
}
