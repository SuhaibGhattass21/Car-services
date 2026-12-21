import type { Page } from '../../../../shared/paging'
import type { FieldLeg } from '../../domain/rules/field-leg.rules'

/** Only the legs of dispatches the caller is on the crew of. */
export interface FieldLegPort {
  list(p: Page & { limit: number }, self: string): Promise<(FieldLeg & { mark: string })[]>
}
