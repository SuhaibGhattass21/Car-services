import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  DECIDE_QC_REFUSALS,
  DISCLOSE_QC_REFUSALS,
  QcReportNotFound,
  ROUTE_QC_REFUSALS,
  refusalOf,
} from '../../domain/errors/quality.errors'
import {
  qcReportListing,
  type QcDecision,
  type QcDisclosure,
  type QcReportFilters,
} from '../../domain/rules/qc-report.rules'
import type { QcReportPort } from '../ports/qc-report.port'
import type { Reach } from '../ports/qc.port'

const sha = (...parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
type Ctx = { key: string; correlation: string }

/** The QC manager decides a report and routes a failure to rework; inspectors disclose small issues. */
export class QcReportService {
  constructor(
    private readonly store: QcReportPort,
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
  private common(actor: Actor, reach: Reach, ctx: Ctx, hash: string) {
    return {
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: hash,
      correlation: ctx.correlation,
    }
  }
  async list(actor: Actor, page: Page, filters: QcReportFilters) {
    const r = await this.reach(actor, 'get_qc_reports')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...x }) => x),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(qcReportListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_qc_reports_id')
    const x = await this.store.find(id, actor.principal, r)
    if (!x) throw new QcReportNotFound()
    return x
  }
  async decide(actor: Actor, id: string, version: number, v: QcDecision, ctx: Ctx) {
    const reach = await this.reach(actor, 'post_qc_reports_id_decide')
    const hash = sha('decide', actor.principal, id, String(version), v.result)
    const out = await this.store.decide({
      ...this.common(actor, reach, ctx, hash),
      id,
      version,
      value: v,
    })
    if (out.outcome === 'done' || out.outcome === 'replay')
      return (out as unknown as { receipt: { version: number } }).receipt
    throw refusalOf(DECIDE_QC_REFUSALS, out.outcome)
  }
  async disclose(actor: Actor, id: string, v: QcDisclosure, ctx: Ctx) {
    const reach = await this.reach(actor, 'post_qc_reports_id_disclose')
    const hash = sha('disclose', actor.principal, id, v.findings)
    const out = await this.store.disclose({ ...this.common(actor, reach, ctx, hash), id, value: v })
    if (out.outcome === 'done' || out.outcome === 'replay')
      return (out as unknown as { receipt: { version: number } }).receipt
    throw refusalOf(DISCLOSE_QC_REFUSALS, out.outcome)
  }
  async route(actor: Actor, id: string, ctx: Ctx) {
    const reach = await this.reach(actor, 'post_qc_reports_id_route')
    const hash = sha('route', actor.principal, id)
    const out = await this.store.route({ ...this.common(actor, reach, ctx, hash), id })
    if (out.outcome === 'done' || out.outcome === 'replay')
      return (out as unknown as { receipt: Record<string, string> }).receipt
    throw refusalOf(ROUTE_QC_REFUSALS, out.outcome)
  }
}
