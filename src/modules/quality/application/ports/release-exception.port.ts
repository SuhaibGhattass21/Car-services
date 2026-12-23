import type { Page } from '../../../../shared/paging'
import type { Receipt } from '../../../../shared/receipt'
import type {
  ExceptionFilters,
  ExceptionResponse,
  ExceptionSummary,
  ReleaseExceptionRecord,
} from '../../domain/rules/release-exception.rules'
import type { Reach } from './qc.port'

export type RespondDone = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: string }
export interface ReleaseExceptionPort {
  list(
    p: Page & { limit: number },
    f: ExceptionFilters,
    self: string,
    r: Reach,
  ): Promise<(ReleaseExceptionRecord & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<ReleaseExceptionRecord | null>
  /** The owner's view; `null` when the disclosure is not theirs. */
  summary(id: string, principal: string): Promise<(ExceptionSummary & { version: number }) | null>
  respond(i: {
    id: string
    value: ExceptionResponse
    principal: string
    key: string
    requestHash: string
    correlation: string
  }): Promise<RespondDone>
}
