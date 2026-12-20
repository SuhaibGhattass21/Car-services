import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import { ownershipListing, type Ownership, type OwnershipFilters } from '../domain/ownership'

/** Which ownerships a staff member reaches: all, or those of vehicles on tasks their department or they hold. */
export type OwnershipReach = { all: boolean; department: boolean; assigned: boolean }
export interface Ownerships {
  list(
    p: Page & { limit: number },
    f: OwnershipFilters,
    self: string,
    r: OwnershipReach,
  ): Promise<(Ownership & { mark: string })[]>
  find(id: string, self: string, r: OwnershipReach): Promise<Ownership | null>
}
/** Who owns, or owned, which vehicle, with the consent evidence behind each transfer. Staff only. */
export class OwnershipService {
  constructor(
    private readonly store: Ownerships,
    private readonly auth: Authorizer,
  ) {}
  private async staff(actor: Actor, operation: string): Promise<OwnershipReach> {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    return r
  }
  async list(actor: Actor, page: Page, filters: OwnershipFilters) {
    const r = await this.staff(actor, 'get_ownerships')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...o }) => o),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(ownershipListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.staff(actor, 'get_ownerships_id')
    const o = await this.store.find(id, actor.principal, r)
    if (!o) throw new Denied(404, 'NOT_FOUND', 'Ownership not found')
    return o
  }
}
