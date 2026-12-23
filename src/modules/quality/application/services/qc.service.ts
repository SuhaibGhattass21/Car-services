import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { CREATE_QC_REFUSALS, WorkOrderNotFound, refusalOf } from '../../domain/errors/quality.errors'
import { qcListing, type NewQc } from '../../domain/rules/qc.rules'
import type { QcPort, Reach } from '../ports/qc.port'

/** An independent reviewer records the service checklist; operations and the workshop read it. */
export class QcService {
  constructor(
    private readonly store: QcPort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<Reach> {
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
  async results(actor: Actor, work: string, page: Page) {
    const r = await this.reach(actor, 'get_work_orders_id_qc_result')
    const rows = await this.store.results(work, { ...page, limit: page.limit + 1 }, actor.principal, r)
    if (!rows) throw new WorkOrderNotFound()
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...o }) => o),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(qcListing(work), page, last.mark, last.id)
          : undefined,
    }
  }
  async create(actor: Actor, work: string, v: NewQc, ctx: { key: string; correlation: string }) {
    const reach = await this.reach(actor, 'post_work_orders_id_qc')
    const out = await this.store.create({
      work,
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_work_orders_id_qc', actor.principal, work, JSON.stringify(v)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay')
      return (out as unknown as { receipt: { version: number } }).receipt
    throw refusalOf(CREATE_QC_REFUSALS, out.outcome)
  }
}
