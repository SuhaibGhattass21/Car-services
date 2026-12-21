import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { HandoverNotFound, JobNotFound, HandoverNotSealed } from '../../domain/errors/custody.errors'
import {
  handoverListing,
  jobHandoversListing,
  type HandoverFilters,
} from '../../domain/rules/handover.rules'
import type { HandoverReadPort, HandoverWho } from '../ports/handover-read.port'

/** Handover packets, read by Operations and the crew, and the summary also by the customer side. */
export class HandoverReadService {
  constructor(
    private readonly store: HandoverReadPort,
    private readonly auth: Authorizer,
  ) {}
  private async who(actor: Actor, operation: string, customers = false): Promise<HandoverWho> {
    if (actor.kind === 'customer') {
      if (!customers) throw new RoleDenied()
      return { all: false, department: false, assigned: false, customer: true }
    }
    const scopes: Scope[] = await this.auth.scopes(actor.principal, operation)
    const w = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
      customer: false,
    }
    if (!w.all && !w.department && !w.assigned) throw new RoleDenied()
    return w
  }
  async list(actor: Actor, page: Page, filters: HandoverFilters) {
    const w = await this.who(actor, 'get_handovers')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, w)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...h }) => h),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(handoverListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  /** The packets of one job, for its owner and the people assigned to it. */
  async forJob(actor: Actor, job: string, page: Page) {
    const w = await this.who(actor, 'get_jobs_id_handovers', true)
    const rows = await this.store.forJob(job, { ...page, limit: page.limit + 1 }, actor.principal, w)
    if (!rows) throw new JobNotFound()
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...h }) => h),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(jobHandoversListing(job), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const w = await this.who(actor, 'get_handovers_id')
    const h = await this.store.find(id, actor.principal, w)
    if (!h) throw new HandoverNotFound()
    return h
  }
  async packet(actor: Actor, id: string) {
    const w = await this.who(actor, 'get_handovers_id_packet')
    const p = await this.store.packet(id, actor.principal, w)
    if (!p) throw new HandoverNotFound()
    if (!p.sealed) throw new HandoverNotSealed()
    return p.value
  }
  async summary(actor: Actor, id: string) {
    const w = await this.who(actor, 'get_handovers_id_summary', true)
    const s = await this.store.summary(id, actor.principal, w)
    // A customer is told nothing of a packet that is still being prepared.
    if (!s || (!s.sealed && w.customer)) throw new HandoverNotFound()
    if (!s.sealed) throw new HandoverNotSealed()
    return s.value
  }
}
