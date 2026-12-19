import { createHash } from 'node:crypto'
import { requireScope, type Authorizer } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import {
  eligibilityListing,
  type Eligibility,
  type EligibilityFilters,
  type NewEligibility,
} from '../domain/eligibility'

export type EligibilityOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'unknown_service'
        | 'unknown_make'
        | 'unknown_model'
        | 'model_of_other_make'
        | 'overlap'
    }
export interface Eligibilities {
  list(p: Page & { limit: number }, f: EligibilityFilters): Promise<(Eligibility & { mark: string })[]>
  find(id: string): Promise<Eligibility | null>
  create(i: {
    value: NewEligibility
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<EligibilityOutcome>
}
const REFUSALS: Record<string, [409 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  unknown_service: [422, 'UNKNOWN_SERVICE', 'The service does not exist'],
  unknown_make: [422, 'UNKNOWN_MAKE', 'The make does not exist or is inactive'],
  unknown_model: [422, 'UNKNOWN_MODEL', 'The model does not exist or is inactive'],
  model_of_other_make: [422, 'MODEL_NOT_OF_MAKE', 'The model does not belong to that make'],
  overlap: [
    409,
    'OVERLAPPING_ELIGIBILITY',
    'That service already covers this vehicle in an overlapping year range',
  ],
}
/** Which vehicles a service is offered to. Super Admin only. */
export class EligibilityService {
  constructor(
    private readonly store: Eligibilities,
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
    if (!b) throw new Denied(404, 'NOT_FOUND', 'Eligibility not found')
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
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
