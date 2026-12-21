import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  createFieldReportRefusal,
  FieldReportNotFound,
  towDecisionRefusal,
} from '../../domain/errors/dispatch.errors'
import {
  fieldReportListing,
  type FieldReportFilters,
  type NewFieldReport,
  type TowDecision,
} from '../../domain/rules/field-report.rules'
import type { FieldReportPort } from '../ports/field-report.port'

/** Field findings from the roadside, and Operations' decision on a tow recommendation. */
export class FieldReportService {
  constructor(
    private readonly store: FieldReportPort,
    private readonly auth: Authorizer,
  ) {}
  private async scopes(actor: Actor, operation: string): Promise<Scope[]> {
    const s: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    if (s.length === 0) throw new RoleDenied()
    return s
  }
  async list(actor: Actor, page: Page, filters: FieldReportFilters) {
    const all = (await this.scopes(actor, 'get_field_reports')).includes('organization')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, all)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...r }) => r),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(fieldReportListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const all = (await this.scopes(actor, 'get_field_reports_id')).includes('organization')
    const r = await this.store.find(id, actor.principal, all)
    if (!r) throw new FieldReportNotFound()
    return r
  }
  async create(actor: Actor, v: NewFieldReport, ctx: { key: string; correlation: string }) {
    const all = (await this.scopes(actor, 'post_field_reports')).includes('organization')
    const out = await this.store.create({
      value: v,
      principal: actor.principal,
      all,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_field_reports', actor.principal, JSON.stringify(v)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw createFieldReportRefusal(out.outcome)
  }
  async decideTow(
    actor: Actor,
    id: string,
    version: number,
    v: TowDecision,
    ctx: { key: string; correlation: string },
  ) {
    const scopes = await this.scopes(actor, 'post_field_reports_id_tow_decision')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    const out = await this.store.decideTow({
      id,
      version,
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(
          [
            'post_field_reports_id_tow_decision',
            actor.principal,
            id,
            String(version),
            JSON.stringify(v),
          ].join('\n'),
        )
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw towDecisionRefusal(out.outcome)
  }
}
