import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { DomainError, RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  BUILD_INVOICE_REFUSALS,
  InvoiceNotFound,
  ISSUE_INVOICE_REFUSALS,
} from '../../domain/errors/payments.errors'
import { invoiceListing, type InvoiceFilters, type NewInvoice } from '../../domain/rules/invoice.rules'
import type { InvoicePort, InvoiceReach } from '../ports/invoice.port'

const sha = (...parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')

/** Finance issues and reads invoices; customers read their own statement and receipt. */
export class InvoiceService {
  constructor(
    private readonly store: InvoicePort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string, customers = false): Promise<InvoiceReach> {
    if (actor.kind === 'customer') {
      if (!customers) throw new RoleDenied()
      return { all: false, department: false, assigned: false, customer: true }
    }
    const scopes: Scope[] = await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    return r
  }
  async list(actor: Actor, page: Page, filters: InvoiceFilters) {
    const r = await this.reach(actor, 'get_invoices')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...x }) => x),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(invoiceListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_invoices_id')
    const x = await this.store.find(id, actor.principal, r)
    if (!x) throw new InvoiceNotFound()
    return x
  }
  async summary(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_invoices_id_summary', true)
    const x = await this.store.summary(id, actor.principal, r)
    if (!x) throw new InvoiceNotFound()
    return x
  }
  async receipt(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_invoices_id_receipt', true)
    const x = await this.store.receipt(id, actor.principal, r)
    if (!x) throw new InvoiceNotFound()
    return x
  }
  async issue(actor: Actor, id: string, version: number, ctx: { key: string; correlation: string }) {
    const reach = await this.reach(actor, 'post_invoices_id_issue')
    const out = await this.store.issue({
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: sha('post_invoices_id_issue', actor.principal, id, String(version)),
      correlation: ctx.correlation,
      id,
      version,
    })
    if (out.outcome === 'done' || out.outcome === 'replay')
      return (out as unknown as { receipt: { version: number } }).receipt
    throw new DomainError(...ISSUE_INVOICE_REFUSALS[out.outcome])
  }
  async build(actor: Actor, job: string, v: NewInvoice, ctx: { key: string; correlation: string }) {
    const reach = await this.reach(actor, 'post_jobs_id_invoices')
    const out = await this.store.build({
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: sha('post_jobs_id_invoices', actor.principal, job, JSON.stringify(v)),
      correlation: ctx.correlation,
      job,
      value: v,
    })
    if (out.outcome === 'done' || out.outcome === 'replay')
      return (out as unknown as { receipt: { version: number } }).receipt
    throw new DomainError(...BUILD_INVOICE_REFUSALS[out.outcome])
  }
}
