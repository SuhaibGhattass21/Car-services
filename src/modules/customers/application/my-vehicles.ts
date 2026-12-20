import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import { myVehicleListing, type MyVehicle } from '../domain/my-vehicle'

export interface MyVehicles {
  list(p: Page & { limit: number }, principal: string): Promise<(MyVehicle & { mark: string })[]>
}
/** The customer's own garage: the vehicles they own right now. */
export class MyVehicleService {
  constructor(private readonly store: MyVehicles) {}
  async list(actor: Actor, page: Page) {
    if (actor.kind !== 'customer') throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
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
