import type { Page } from '../../../../shared/paging'
import type { Movement, MovementFilters } from '../../domain/rules/movement.rules'
import type { Reach } from './purchase.port'

export interface MovementPort {
  list(
    p: Page & { limit: number },
    f: MovementFilters,
    self: string,
    r: Reach,
  ): Promise<(Movement & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<Movement | null>
}
