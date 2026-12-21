import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type { Delay, DelayFilters, NewDelay } from '../../domain/rules/delay.rules'
import type { JobReach } from './dispatch-create.port'

export type CreateDelayRefusal =
  'conflict' | 'not_found' | 'job_closed' | 'invalid_dispatch' | 'invalid_period'
export type CreateDelayOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: CreateDelayRefusal }
export interface DelayPort {
  list(
    p: Page & { limit: number },
    f: DelayFilters,
    self: string,
    r: JobReach,
  ): Promise<(Delay & { mark: string })[]>
  find(id: string, self: string, r: JobReach): Promise<Delay | null>
  create(i: {
    value: NewDelay
    principal: string
    reach: JobReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<CreateDelayOutcome>
}
