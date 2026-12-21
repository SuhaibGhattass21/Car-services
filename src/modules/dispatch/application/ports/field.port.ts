import type { Page } from '../../../../shared/paging'
import type { FieldAssignment, FieldBrief, FieldWork } from '../../domain/rules/field.rules'

/** Everything here is limited to the dispatches the caller is on the crew of. */
export interface FieldPort {
  list(p: Page & { limit: number }, self: string): Promise<(FieldAssignment & { mark: string })[]>
  brief(id: string, self: string): Promise<FieldBrief | null>
  work(
    id: string,
    p: Page & { limit: number },
    self: string,
  ): Promise<(FieldWork & { mark: string })[] | null>
}
