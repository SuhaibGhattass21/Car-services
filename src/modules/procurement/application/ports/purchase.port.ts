import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type {
  NewPurchase,
  PurchaseAction,
  PurchaseFilter,
  PurchaseRecord,
} from '../../domain/rules/purchase.rules'

export type Reach = { all: boolean; department: boolean; assigned: boolean }
export type PurchaseOutcome = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: string }
type Ctx = { key: string; requestHash: string; correlation: string; principal: string; reach: Reach }
export type ManagerView = Pick<
  PurchaseRecord,
  'id' | 'kind' | 'provider' | 'job' | 'department' | 'state'
> & {
  total: number
  revision: number
  lines: Record<string, unknown>[]
}
export interface PurchasePort {
  list(
    f: PurchaseFilter,
    p: Page & { limit: number },
    self: string,
    r: Reach,
  ): Promise<(PurchaseRecord & { mark: string })[]>
  read(id: string, self: string, r: Reach): Promise<PurchaseRecord | null>
  managerView(id: string, self: string, r: Reach): Promise<ManagerView | null>
  create(i: Ctx & { value: NewPurchase }): Promise<PurchaseOutcome>
  act(i: Ctx & { id: string; version: number; action: PurchaseAction }): Promise<PurchaseOutcome>
}
