import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import {
  feeComponentListing,
  type FeeComponent,
  type FeeComponentFilters,
} from '../domain/fee-component'

/** Which components a staff member reaches: all, or those of offers on requests their department or they hold a task on. */
export type FeeComponentReach = { all: boolean; department: boolean; assigned: boolean }
export interface FeeComponents {
  list(
    p: Page & { limit: number },
    f: FeeComponentFilters,
    self: string,
    r: FeeComponentReach,
  ): Promise<(FeeComponent & { mark: string })[]>
  find(id: string, self: string, r: FeeComponentReach): Promise<FeeComponent | null>
}
/** The disclosed charge items of a fee offer. Staff only. */
export class FeeComponentService {
  constructor(
    private readonly store: FeeComponents,
    private readonly auth: Authorizer,
  ) {}
  private async staff(actor: Actor, operation: string): Promise<FeeComponentReach> {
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
  async list(actor: Actor, page: Page, filters: FeeComponentFilters) {
    const r = await this.staff(actor, 'get_fee_components')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...c }) => c),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(feeComponentListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.staff(actor, 'get_fee_components_id')
    const c = await this.store.find(id, actor.principal, r)
    if (!c) throw new Denied(404, 'NOT_FOUND', 'Fee component not found')
    return c
  }
}
