import type { ExportFilters } from '../../domain/rules/export.rules'

export type ExportReach = { all: boolean; department: boolean; assigned: boolean }
/** The export asked for more than it may hold; the request must be narrowed. */
export class ExportTooLarge extends Error {}
export interface ExportSource {
  /**
   * The records of a report that the requester can read, within the period and state asked for.
   * Visibility is the one of the screen that lists them, so an export shows nothing more.
   */
  rows(
    report: string,
    filters: ExportFilters,
    principal: string,
    reach: ExportReach,
  ): Promise<Record<string, unknown>[]>
}
