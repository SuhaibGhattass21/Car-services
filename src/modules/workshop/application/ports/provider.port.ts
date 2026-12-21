import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type {
  NewProvider,
  Provider,
  ProviderCommercial,
  ProviderFilters,
} from '../../domain/rules/provider.rules'

export type CreateProviderRefusal = 'conflict' | 'invalid_contract' | 'provider_exists'
export type CreateProviderOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: CreateProviderRefusal }
export interface ProviderPort {
  list(p: Page & { limit: number }, f: ProviderFilters): Promise<(Provider & { mark: string })[]>
  find(id: string): Promise<Provider | null>
  commercial(id: string): Promise<ProviderCommercial | null>
  create(i: {
    value: NewProvider
    principal: string
    key: string
    requestHash: string
    correlation: string
  }): Promise<CreateProviderOutcome>
}
