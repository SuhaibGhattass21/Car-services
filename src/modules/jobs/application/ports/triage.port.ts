import type { Page } from '../../../../shared/paging'
import type { Triage, TriageFilters } from '../../domain/rules/triage.rules'
import type { RequestReach } from './request.port'

export interface TriagePort {
  list(
    p: Page & { limit: number },
    f: TriageFilters,
    self: string,
    r: RequestReach,
  ): Promise<(Triage & { mark: string })[]>
  find(id: string, self: string, r: RequestReach): Promise<Triage | null>
}
