import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { myVehicleListing } from '../../domain/rules/my-vehicle.rules'
import { MyVehiclePort } from '../ports/my-vehicle.port'
/** The customer's own garage: the vehicles they own right now. */
export class MyVehicleService {
  constructor(private readonly store: MyVehiclePort) {}
  async list(actor: Actor, page: Page) {
    if (actor.kind !== 'customer') throw new RoleDenied()
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, actor.principal)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...v }) => v),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(myVehicleListing(), page, last.mark, last.id)
          : undefined,
    }
  }
}
