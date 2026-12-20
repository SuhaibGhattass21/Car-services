import type { Receipt } from '../../../../shared/receipt'
import { type Page } from '../../../../shared/paging'
import {
  type ExceptionFilters,
  type ExceptionRecord,
  type NewException,
} from '../../domain/rules/exception-record.rules'

/** Whose exception records the caller may see: by requester's department, direct reports, or their own. */
export type ExceptionReach = { all: boolean; department: boolean; own: boolean; related: boolean }
export type ExceptionOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'not_found'
        | 'stale'
        | 'unknown_target'
        | 'stale_revision'
        | 'bad_evidence'
        | 'duplicate'
        | 'invalid_state'
        | 'self_apply'
        | 'votes_missing'
    }
export interface ExceptionRecordPort {
  list(
    p: Page & { limit: number },
    f: ExceptionFilters,
    self: string,
    r: ExceptionReach,
  ): Promise<(ExceptionRecord & { mark: string })[]>
  find(id: string, self: string, r: ExceptionReach): Promise<ExceptionRecord | null>
  create(i: {
    value: NewException
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<ExceptionOutcome>
  apply(i: {
    id: string
    version: number
    key: string
    requestHash: string
    actor: string
    reach: ExceptionReach
    correlation: string
  }): Promise<ExceptionOutcome>
}
