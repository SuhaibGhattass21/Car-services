import { ServiceNotFound } from '../../domain/errors/catalog.errors'
import { serviceRefusal } from '../../domain/errors/catalog.errors'
import { createHash } from 'node:crypto'
import { requireScope, type Authorizer } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { DomainError } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  serviceListing,
  type NewService,
  type ServiceFilters,
} from '../../domain/rules/service-admin.rules'
import { ServiceOutcome, ServicePort } from '../ports/service.port'
/** Offered services and the lifecycle that puts them on sale. Super Admin only. */
export class ServiceAdminService {
  constructor(
    private readonly store: ServicePort,
    private readonly auth: Authorizer,
  ) {}
  private done(out: ServiceOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    if (out.outcome === 'not_ready')
      throw new DomainError(
        'invalid',
        'SERVICE_NOT_READY',
        'Not ready to activate: ' + out.missing.join(', '),
      )
    throw serviceRefusal(out.outcome)
  }
  async list(actor: Actor, page: Page, filters: ServiceFilters) {
    await requireScope(this.auth, actor, 'get_services', 'organization')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...s }) => s),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(serviceListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    await requireScope(this.auth, actor, 'get_services_id', 'organization')
    const s = await this.store.find(id)
    if (!s) throw new ServiceNotFound()
    return s
  }
  async create(actor: Actor, v: NewService, ctx: { key: string; id: string; correlation: string }) {
    await requireScope(this.auth, actor, 'post_services', 'organization')
    return this.done(
      await this.store.create({
        value: v,
        id: ctx.id,
        key: ctx.key,
        requestHash: createHash('sha256')
          .update(['post_services', actor.principal, JSON.stringify(v)].join('\n'))
          .digest('hex'),
        receipt: { id: ctx.id, version: 1, state: 'inactive', correlation: ctx.correlation },
        actor: actor.principal,
        correlation: ctx.correlation,
      }),
    )
  }
  async change(
    actor: Actor,
    action: 'activate' | 'retire',
    id: string,
    version: number,
    reason: string | null,
    ctx: { key: string; correlation: string },
  ) {
    const operation = action === 'activate' ? 'post_services_id_activate' : 'post_services_id_retire'
    await requireScope(this.auth, actor, operation, 'organization')
    return this.done(
      await this.store.change({
        action,
        id,
        version,
        reason,
        key: ctx.key,
        requestHash: createHash('sha256')
          .update([operation, actor.principal, id, String(version), reason ?? ''].join('\n'))
          .digest('hex'),
        actor: actor.principal,
        correlation: ctx.correlation,
      }),
    )
  }
}
