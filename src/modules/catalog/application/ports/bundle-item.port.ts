import type { Receipt } from '../../../../shared/receipt'
import { type Page } from '../../../../shared/paging'
import {
  type BundleItem,
  type BundleItemFilters,
  type NewBundleItem,
} from '../../domain/rules/bundle-item.rules'

export type BundleItemOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | { outcome: 'conflict' | 'unknown_bundle' | 'unknown_service' | 'duplicate' }
export interface BundleItemPort {
  list(p: Page & { limit: number }, f: BundleItemFilters): Promise<(BundleItem & { mark: string })[]>
  find(id: string): Promise<BundleItem | null>
  create(i: {
    value: NewBundleItem
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<BundleItemOutcome>
}
