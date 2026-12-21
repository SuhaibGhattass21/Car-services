import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type {
  Compatibility,
  CompatibilityFilters,
  NewCompatibility,
} from '../../domain/rules/compatibility.rules'

export type CreateCompatibilityRefusal = 'conflict' | 'invalid_provider' | 'invalid_lookup' | 'duplicate'
export type CreateCompatibilityOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: CreateCompatibilityRefusal }
export interface CompatibilityPort {
  list(
    p: Page & { limit: number },
    f: CompatibilityFilters,
  ): Promise<(Compatibility & { mark: string })[]>
  find(id: string): Promise<Compatibility | null>
  create(i: {
    value: NewCompatibility
    principal: string
    key: string
    requestHash: string
    correlation: string
  }): Promise<CreateCompatibilityOutcome>
}
