import type { Receipt } from '../../../../shared/receipt'
import type { NewDispatch } from '../../domain/rules/dispatch-create.rules'

/** Which jobs a staff member reaches: all, or those they coordinate or hold a task on. */
export type JobReach = { all: boolean; department: boolean; assigned: boolean }
export type CreateDispatchRefusal =
  | 'conflict'
  | 'not_found'
  | 'stale'
  | 'job_not_open'
  | 'no_district'
  | 'dispatch_exists'
  | 'invalid_team'
  | 'cross_district'
  | 'team_unavailable'
  | 'invalid_eta'
  | 'not_ready'
  | 'invalid_crew'
  | 'not_on_team'
  | 'not_on_shift'
  | 'crew_busy'
  | 'invalid_unit'
  | 'invalid_provider'
export type CreateDispatchOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: CreateDispatchRefusal }
export interface DispatchCreatePort {
  create(i: {
    job: string
    version: number
    value: NewDispatch
    principal: string
    reach: JobReach
    key: string
    requestHash: string
    correlation: string
  }): Promise<CreateDispatchOutcome>
}
