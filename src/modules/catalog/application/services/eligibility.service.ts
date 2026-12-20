import { EligibilityNotFound } from '../../domain/errors/catalog.errors'
import { eligibilityRefusal } from '../../domain/errors/catalog.errors'
import { createHash } from 'node:crypto'
import { requireScope, type Authorizer } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  eligibilityListing,
  type EligibilityFilters,
  type NewEligibility,
} from '../../domain/rules/eligibility.rules'
import { EligibilityPort } from '../ports/eligibility.port'
/** Which vehicles a service is offered to. Super Admin only. */
export class EligibilityService {
  constructor(
    private readonly store: EligibilityPort,
    private readonly auth: Authorizer,
  ) {}
  async list(actor: Actor, page: Page, filters: EligibilityFilters) {
    await requireScope(this.auth, actor, 'get_eligibilities', 'organization')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...b }) => b),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(eligibilityListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    await requireScope(this.auth, actor, 'get_eligibilities_id', 'organization')
    const b = await this.store.find(id)
    if (!b) throw new EligibilityNotFound()
    return b
  }
  async create(actor: Actor, v: NewEligibility, ctx: { key: string; id: string; correlation: string }) {
    await requireScope(this.auth, actor, 'post_eligibilities', 'organization')
    const out = await this.store.create({
      value: v,
      id: ctx.id,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(
          [
            'post_eligibilities',
            v.service,
            v.make,
            v.model ?? '',
            v.from_year ?? '',
            v.to_year ?? '',
          ].join('\n'),
        )
        .digest('hex'),
      receipt: { id: ctx.id, version: 1, state: 'active', correlation: ctx.correlation },
      actor: actor.principal,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw eligibilityRefusal(out.outcome)
  }
}
