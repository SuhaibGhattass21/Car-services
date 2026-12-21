import type { Page } from '../../../../shared/paging'
import type { FleetPoint } from '../../domain/rules/fleet-map.rules'

export interface FleetMapPort {
  list(
    p: Page & { limit: number },
    f: { district?: string },
    staleAfterSeconds: number,
  ): Promise<(FleetPoint & { mark: string })[]>
}
