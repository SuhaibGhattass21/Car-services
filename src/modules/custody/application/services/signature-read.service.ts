import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { SignatureNotFound } from '../../domain/errors/custody.errors'
import { signatureListing, type SignatureFilters } from '../../domain/rules/signature.rules'
import type { CustodyReach } from '../ports/custody-read.port'
import type { SignatureReadPort } from '../ports/signature-read.port'

/** Operations reads who confirmed which packet, for the handovers of the jobs it reaches. */
export class SignatureReadService {
  constructor(
    private readonly store: SignatureReadPort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<CustodyReach> {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    return r
  }
  async list(actor: Actor, page: Page, filters: SignatureFilters) {
    const r = await this.reach(actor, 'get_signatures')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...s }) => s),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(signatureListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_signatures_id')
    const s = await this.store.find(id, actor.principal, r)
    if (!s) throw new SignatureNotFound()
    return s
  }
}
