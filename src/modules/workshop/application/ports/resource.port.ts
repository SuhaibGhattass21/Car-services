import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type { NewResource, Resource, ResourceFilters } from '../../domain/rules/resource.rules'

export type CreateResourceRefusal = 'conflict' | 'invalid_workshop' | 'invalid_staff' | 'duplicate'
export type CreateResourceOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: CreateResourceRefusal }
export interface ResourcePort {
  list(p: Page & { limit: number }, f: ResourceFilters): Promise<(Resource & { mark: string })[]>
  find(id: string): Promise<Resource | null>
  create(i: {
    value: NewResource
    principal: string
    key: string
    requestHash: string
    correlation: string
  }): Promise<CreateResourceOutcome>
}
