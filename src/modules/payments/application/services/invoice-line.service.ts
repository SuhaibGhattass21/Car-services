import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { InvoiceLineNotFound } from '../../domain/errors/payments.errors'
import { invoiceLineListing, type InvoiceLineFilters } from '../../domain/rules/invoice-line.rules'
import type { AdjustmentReach } from '../ports/adjustment.port'
import type { InvoiceLinePort } from '../ports/invoice-line.port'

/** Finance reads the approved charges an invoice was built from. */
export class InvoiceLineService {
  constructor(
    private readonly store: InvoiceLinePort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<AdjustmentReach> {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    return r
  }
  async list(actor: Actor, page: Page, filters: InvoiceLineFilters) {
    const r = await this.reach(actor, 'get_invoice_lines')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...x }) => x),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(invoiceLineListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_invoice_lines_id')
    const x = await this.store.find(id, actor.principal, r)
    if (!x) throw new InvoiceLineNotFound()
    return x
  }
}
