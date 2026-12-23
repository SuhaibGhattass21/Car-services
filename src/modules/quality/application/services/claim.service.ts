import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { CLAIM_REFUSALS, ClaimNotFound, refusalOf } from '../../domain/errors/quality.errors'
import {
  claimListing,
  type ClaimDecision,
  type ClaimFilters,
  type ClaimReview,
  type NewClaim,
} from '../../domain/rules/claim.rules'
import type { ClaimDone, ClaimPort } from '../ports/claim.port'
import type { Reach } from '../ports/qc.port'

const sha = (...parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
type Ctx = { key: string; correlation: string }
const receiptOf = (out: ClaimDone) => {
  if (out.outcome === 'done' || out.outcome === 'replay')
    return (out as unknown as { receipt: { version: number } }).receipt
  throw refusalOf(CLAIM_REFUSALS, out.outcome)
}

/** Customer Service raises claims against recorded provider terms; a manager reviews and decides them. */
export class ClaimService {
  constructor(
    private readonly store: ClaimPort,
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
  async list(actor: Actor, page: Page, filters: ClaimFilters) {
    const r = await this.reach(actor, 'get_claims')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...x }) => x),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(claimListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_claims_id')
    const x = await this.store.find(id, actor.principal, r)
    if (!x) throw new ClaimNotFound()
    return x
  }
  async create(actor: Actor, id: string, v: NewClaim, ctx: Ctx) {
    const r = await this.reach(actor, 'post_claims')
    const hash = sha('post_claims', actor.principal, JSON.stringify(v))
    return receiptOf(await this.store.create({ ...this.common(actor, r, ctx, hash), id, value: v }))
  }
  async review(actor: Actor, id: string, version: number, v: ClaimReview, ctx: Ctx) {
    const r = await this.reach(actor, 'post_claims_id_review')
    const hash = sha('post_claims_id_review', actor.principal, id, String(version), JSON.stringify(v))
    return receiptOf(
      await this.store.review({ ...this.common(actor, r, ctx, hash), id, version, value: v }),
    )
  }
  async decide(actor: Actor, id: string, version: number, v: ClaimDecision, ctx: Ctx) {
    const r = await this.reach(actor, 'post_claims_id_decide')
    const hash = sha('post_claims_id_decide', actor.principal, id, String(version), JSON.stringify(v))
    return receiptOf(
      await this.store.decide({ ...this.common(actor, r, ctx, hash), id, version, value: v }),
    )
  }
}
