import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type { District, EligibleTeam, NewDistrict } from '../../domain/rules/district.rules'
import type { JobReach } from './dispatch-create.port'

export type CreateDistrictOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: 'conflict' | 'duplicate_code' }
export type EligibleOutcome =
  | { outcome: 'ok'; items: (EligibleTeam & { mark: string })[] }
  | { outcome: 'not_found' | 'no_district' | 'cross_district' }
export interface DistrictPort {
  list(p: Page & { limit: number }): Promise<(District & { mark: string })[]>
  find(id: string): Promise<District | null>
  create(i: {
    value: NewDistrict
    principal: string
    key: string
    requestHash: string
    correlation: string
  }): Promise<CreateDistrictOutcome>
  eligible(
    district: string,
    job: string,
    p: Page & { limit: number },
    self: string,
    r: JobReach,
  ): Promise<EligibleOutcome>
}
