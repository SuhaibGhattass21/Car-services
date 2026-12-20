import type { Receipt } from '../../../../shared/receipt'
import { type Page } from '../../../../shared/paging'
import {
  type NewService,
  type ServiceFilters,
  type ServiceRecord,
} from '../../domain/rules/service-admin.rules'

export type ServiceOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'not_found'
        | 'stale'
        | 'invalid_state'
        | 'duplicate'
        | 'bad_category'
        | 'bad_workflow'
        | 'bad_intake'
        | 'bad_diagnosis'
        | 'bad_qc'
        | 'bad_pricing'
    }
  | { outcome: 'not_ready'; missing: string[] }
export interface ServicePort {
  list(p: Page & { limit: number }, f: ServiceFilters): Promise<(ServiceRecord & { mark: string })[]>
  find(id: string): Promise<ServiceRecord | null>
  create(i: {
    value: NewService
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<ServiceOutcome>
  change(i: {
    action: 'activate' | 'retire'
    id: string
    version: number
    reason: string | null
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<ServiceOutcome>
}
