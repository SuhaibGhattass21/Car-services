import type { Receipt } from '../../../../shared/receipt'
import { type Page } from '../../../../shared/paging'
import {
  type LookupRecord,
  type LookupFilters,
  type NewLookup,
} from '../../domain/rules/lookup-admin.rules'

export type LookupOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome: 'conflict' | 'unknown_parent' | 'wrong_parent' | 'duplicate'
    }
export interface LookupPort {
  list(p: Page & { limit: number }, f: LookupFilters): Promise<(LookupRecord & { mark: string })[]>
  find(id: string): Promise<LookupRecord | null>
  create(i: {
    value: NewLookup
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<LookupOutcome>
}
