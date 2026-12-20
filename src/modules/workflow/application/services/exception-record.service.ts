import { RoleDenied } from '../../../../shared/errors'
import { ExceptionRecordNotFound } from '../../domain/errors/workflow.errors'
import { exceptionRecordRefusal } from '../../domain/errors/workflow.errors'
import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  exceptionListing,
  type ExceptionFilters,
  type NewException,
} from '../../domain/rules/exception-record.rules'
import { ExceptionReach, ExceptionOutcome, ExceptionRecordPort } from '../ports/exception-record.port'
/** Overrides that need a reason and independent votes before they are used once. */
export class ExceptionRecordService {
  constructor(
    private readonly store: ExceptionRecordPort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<ExceptionReach> {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      own: scopes.includes('own') || scopes.includes('assigned'),
      related: scopes.includes('related'),
    }
    if (!r.all && !r.department && !r.own && !r.related) throw new RoleDenied()
    return r
  }
  private done(out: ExceptionOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw exceptionRecordRefusal(out.outcome)
  }
  async list(actor: Actor, page: Page, filters: ExceptionFilters) {
    const r = await this.reach(actor, 'get_exception_records')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...e }) => e),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(exceptionListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_exception_records_id')
    const e = await this.store.find(id, actor.principal, r)
    if (!e) throw new ExceptionRecordNotFound()
    return e
  }
  async create(actor: Actor, v: NewException, ctx: { key: string; id: string; correlation: string }) {
    await this.reach(actor, 'post_exception_records')
    return this.done(
      await this.store.create({
        value: v,
        id: ctx.id,
        key: ctx.key,
        requestHash: createHash('sha256')
          .update(['post_exception_records', actor.principal, JSON.stringify(v)].join('\n'))
          .digest('hex'),
        receipt: { id: ctx.id, version: 1, state: 'pending', correlation: ctx.correlation },
        actor: actor.principal,
        correlation: ctx.correlation,
      }),
    )
  }
  async apply(actor: Actor, id: string, version: number, ctx: { key: string; correlation: string }) {
    const reach = await this.reach(actor, 'post_exception_records_id_apply')
    return this.done(
      await this.store.apply({
        id,
        version,
        key: ctx.key,
        requestHash: createHash('sha256')
          .update(['post_exception_records_id_apply', actor.principal, id, String(version)].join('\n'))
          .digest('hex'),
        actor: actor.principal,
        reach,
        correlation: ctx.correlation,
      }),
    )
  }
}
