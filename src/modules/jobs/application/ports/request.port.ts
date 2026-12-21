import type { Receipt } from '../../../../shared/receipt'
import type { Actor } from '../../../../shared/actor'
import { type Page } from '../../../../shared/paging'
import {
  type NewRequest,
  type RequestFilters,
  type RequestRecord,
} from '../../domain/rules/request.rules'

/** Which requests a staff member reaches: all, those they created, those they coordinate, or those on tasks their department or they hold. */
export type RequestReach = { all: boolean; department: boolean; assigned: boolean }
export type RequestRefusal =
  | 'conflict'
  | 'customer_required'
  | 'invalid_customer'
  | 'not_authorized'
  | 'invalid_vehicle'
  | 'invalid_service'
export type RequestOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: RequestRefusal }
export interface RequestPort {
  list(
    p: Page & { limit: number },
    f: RequestFilters,
    self: string,
    r: RequestReach,
  ): Promise<(RequestRecord & { mark: string })[]>
  /** One request in the caller's reach, or null when it is absent or outside it. */
  find(id: string, self: string, r: RequestReach): Promise<RequestRecord | null>
  create(i: {
    value: NewRequest
    id: string
    actor: Actor
    key: string
    requestHash: string
    correlation: string
  }): Promise<RequestOutcome>
}
