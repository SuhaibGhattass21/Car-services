import type { Receipt } from '../../../../shared/receipt'
import { type Page } from '../../../../shared/paging'
import {
  type Contact,
  type Customer,
  type CustomerFilters,
  type Deactivation,
  type NewCustomer,
} from '../../domain/rules/customer.rules'

/** Which customers a staff member reaches: all, or those on tasks their department or they hold. */
export type CustomerReach = { all: boolean; department: boolean; assigned: boolean }
export type CustomerRefusal =
  'conflict' | 'not_found' | 'stale' | 'proof' | 'inactive' | 'bad_case' | 'open_jobs' | 'open_balance'
export type CustomerOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: CustomerRefusal }
export interface CustomerPort {
  list(
    p: Page & { limit: number },
    f: CustomerFilters,
    self: string,
    r: CustomerReach,
  ): Promise<(Customer & { mark: string })[]>
  find(id: string, self: string, r: CustomerReach): Promise<Customer | null>
  contact(id: string, self: string, r: CustomerReach, correlation: string): Promise<Contact | null>
  link(i: {
    value: NewCustomer
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<CustomerOutcome>
  deactivate(i: {
    id: string
    value: Deactivation
    version: number
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<CustomerOutcome>
}
