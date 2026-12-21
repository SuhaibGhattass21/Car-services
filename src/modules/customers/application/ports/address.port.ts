import type { Receipt } from '../../../../shared/receipt'
import { type Page } from '../../../../shared/paging'
import { type Address, type AddressFilters, type NewAddress } from '../../domain/rules/address.rules'

export type AddressOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | { outcome: 'conflict' | 'not_found' | 'stale' | 'limit' }
export interface AddressPort {
  list(
    p: Page & { limit: number },
    f: AddressFilters,
    self: string,
  ): Promise<(Address & { mark: string })[]>
  find(id: string, self: string): Promise<Address | null>
  create(i: {
    value: NewAddress
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<AddressOutcome>
  archive(i: {
    id: string
    version: number
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<AddressOutcome>
}
