import type { Page } from '../../../../shared/paging'
import type { Metric, ReportQuery } from '../../domain/rules/report.rules'

export type ReportReach = { all: boolean; department: boolean; assigned: boolean }
export interface ReportPort {
  /** Aggregate rows of one allow-listed report within the caller's reach, ordered by group. */
  run(
    key: string,
    q: ReportQuery,
    self: string,
    r: ReportReach,
    p: Page & { limit: number },
    offset: number,
  ): Promise<Metric[]>
}
