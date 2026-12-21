import { type Page } from '../../../../shared/paging'
import { type NewTraining, type Training, type TrainingFilters } from '../../domain/rules/training.rules'
import type { Receipt } from '../../../../shared/receipt'

/** Which records a caller may read or manage: all, their department's, their direct reports', or their own. */
export type Reach = { all: boolean; department: boolean; reports: boolean; own: boolean }
export type TrainingOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'not_found'
        | 'unknown_staff'
        | 'bad_proof'
        | 'stale'
        | 'invalid_state'
        | 'expiry_conflict'
        | 'no_proof'
        | 'expired'
        | 'self_verify'
    }
export type Write = {
  id: string
  version: number
  key: string
  requestHash: string
  actor: string
  correlation: string
}
export interface Trainings {
  list(
    p: Page & { limit: number },
    f: TrainingFilters,
    self: string,
    r: Reach,
  ): Promise<(Training & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<Training | null>
  create(i: {
    value: NewTraining
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    reach: Reach
    actor: string
    correlation: string
  }): Promise<TrainingOutcome>
  complete(i: Write & { completed: string; proof?: string }): Promise<TrainingOutcome>
  verify(i: Write & { reach: Reach }): Promise<TrainingOutcome>
}
