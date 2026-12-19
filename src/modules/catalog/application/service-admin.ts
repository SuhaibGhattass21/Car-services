import { createHash } from 'node:crypto'
import { requireScope, type Authorizer } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import {
  serviceListing,
  type NewService,
  type ServiceFilters,
  type ServiceRecord,
} from '../domain/service-admin'

export type ServiceOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'not_found'
        | 'stale'
        | 'invalid_state'
        | 'duplicate'
        | 'bad_category'
        | 'bad_workflow'
        | 'bad_intake'
        | 'bad_diagnosis'
        | 'bad_qc'
        | 'bad_pricing'
    }
  | { outcome: 'not_ready'; missing: string[] }
export interface ServiceStore {
  list(p: Page & { limit: number }, f: ServiceFilters): Promise<(ServiceRecord & { mark: string })[]>
  find(id: string): Promise<ServiceRecord | null>
  create(i: {
    value: NewService
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<ServiceOutcome>
  change(i: {
    action: 'activate' | 'retire'
    id: string
    version: number
    reason: string | null
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<ServiceOutcome>
}
const bad = (what: string): [422, string, string] => [
  422,
  'INVALID_' + what.toUpperCase(),
  `The ${what} does not exist, has the wrong kind or is retired`,
]
const REFUSALS: Record<string, [404 | 409 | 412 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Service not found'],
  stale: [412, 'STALE_VERSION', 'The service changed since you read it'],
  invalid_state: [409, 'INVALID_STATE', 'The service is not in a state that allows this'],
  duplicate: [409, 'DUPLICATE_SERVICE', 'That code and revision already exists'],
  bad_category: bad('category'),
  bad_workflow: bad('workflow'),
  bad_intake: bad('intake'),
  bad_diagnosis: bad('diagnosis'),
  bad_qc: bad('qc'),
  bad_pricing: bad('pricing'),
}
/** Offered services and the lifecycle that puts them on sale. Super Admin only. */
export class ServiceAdminService {
  constructor(
    private readonly store: ServiceStore,
    private readonly auth: Authorizer,
  ) {}
  private done(out: ServiceOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    if (out.outcome === 'not_ready')
      throw new Denied(422, 'SERVICE_NOT_READY', 'Not ready to activate: ' + out.missing.join(', '))
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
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
    if (!s) throw new Denied(404, 'NOT_FOUND', 'Service not found')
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
