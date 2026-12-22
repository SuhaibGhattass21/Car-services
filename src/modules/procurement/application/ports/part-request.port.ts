import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type {
  NewPartRequest,
  PartAction,
  PartFilters,
  PartRequest,
} from '../../domain/rules/part-request.rules'
import type { Reach } from './purchase.port'

export type PartOutcome = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: string }
type Ctx = { principal: string; reach: Reach; key: string; requestHash: string; correlation: string }
export interface PartRequestPort {
  list(
    p: Page & { limit: number },
    f: PartFilters,
    self: string,
    r: Reach,
  ): Promise<(PartRequest & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<PartRequest | null>
  create(i: Ctx & { value: NewPartRequest }): Promise<PartOutcome>
  act(i: Ctx & { id: string; version: number; action: PartAction }): Promise<PartOutcome>
}
