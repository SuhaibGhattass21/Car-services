import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  CREATE_REPAIR_LOG_REFUSALS,
  RepairLogNotFound,
  refusalOf,
} from '../../domain/errors/workshop.errors'
import {
  repairLogListing,
  type NewRepairLog,
  type RepairLogFilters,
} from '../../domain/rules/repair-log.rules'
import type { WorkshopReach } from '../ports/diagnosis-read.port'
import type { RepairLogPort } from '../ports/repair-log.port'

/** Technicians and workshops record what was done on a work order; they read what they can reach. */
export class RepairLogService {
  constructor(
    private readonly store: RepairLogPort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<WorkshopReach> {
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
  async list(actor: Actor, page: Page, filters: RepairLogFilters) {
    const r = await this.reach(actor, 'get_repair_logs')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...l }) => l),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(repairLogListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_repair_logs_id')
    const l = await this.store.find(id, actor.principal, r)
    if (!l) throw new RepairLogNotFound()
    return l
  }
  async create(actor: Actor, v: NewRepairLog, ctx: { key: string; correlation: string }) {
    const reach = await this.reach(actor, 'post_repair_logs')
    const out = await this.store.create({
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_repair_logs', actor.principal, JSON.stringify(v)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw refusalOf(CREATE_REPAIR_LOG_REFUSALS, out.outcome)
  }
}
