import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { DistrictNotFound, districtRefusal } from '../../domain/errors/dispatch.errors'
import { districtListing, eligibleListing, type NewDistrict } from '../../domain/rules/district.rules'
import type { DistrictPort } from '../ports/district.port'

/** Districts are shared reference data, so any granted scope reads all of them. */
export class DistrictService {
  constructor(
    private readonly store: DistrictPort,
    private readonly auth: Authorizer,
  ) {}
  private async scopes(actor: Actor, operation: string): Promise<Scope[]> {
    const s: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    if (s.length === 0) throw new RoleDenied()
    return s
  }
  async list(actor: Actor, page: Page) {
    await this.scopes(actor, 'get_districts')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 })
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...d }) => d),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(districtListing, page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    await this.scopes(actor, 'get_districts_id')
    const d = await this.store.find(id)
    if (!d) throw new DistrictNotFound()
    return d
  }
  async create(actor: Actor, v: NewDistrict, ctx: { key: string; correlation: string }) {
    await this.scopes(actor, 'post_districts')
    const out = await this.store.create({
      value: v,
      principal: actor.principal,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_districts', actor.principal, JSON.stringify(v)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw districtRefusal(out.outcome)
  }
  /** Teams of this district that are free to be sent to the job. */
  async eligible(actor: Actor, district: string, job: string, page: Page) {
    const scopes = await this.scopes(actor, 'get_districts_id_eligible')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    const out = await this.store.eligible(
      district,
      job,
      { ...page, limit: page.limit + 1 },
      actor.principal,
      reach,
    )
    if (out.outcome !== 'ok') throw districtRefusal(out.outcome)
    const items = out.items.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...t }) => t),
      next_cursor:
        out.items.length > items.length && last
          ? encodeCursor(eligibleListing(district, job), page, last.mark, last.id)
          : undefined,
    }
  }
}
