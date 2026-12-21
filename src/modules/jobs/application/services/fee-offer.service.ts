import { FeeOfferNotFound } from '../../domain/errors/jobs.errors'
import { feeOfferRefusal } from '../../domain/errors/jobs.errors'
import { createHash } from 'node:crypto'
import type { Capabilities } from '../../../identity/application/ports/capability.port'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { DomainError, RoleDenied } from '../../../../shared/errors'
import { codeDigest, sameDigest } from '../../../identity/domain/rules/credentials.rules'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { feeOfferListing, type FeeOfferFilters, type Review } from '../../domain/rules/fee-offer.rules'
import { FeeOfferReach, Party, FeeOfferOutcome, Ctx, FeeOfferPort } from '../ports/fee-offer.port'
const hash = (parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
/** Fee offers: Operations proposes, Finance reviews, Operations publishes, the customer or guest decides. */
export class FeeOfferService {
  constructor(
    private readonly store: FeeOfferPort,
    private readonly auth: Authorizer,
    private readonly capabilities: Capabilities,
  ) {}
  private async staff(actor: Actor, operation: string): Promise<FeeOfferReach> {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    return r
  }
  /** A customer account, or a guest's request-only capability. Staff and contractors are neither. */
  private async party(actor: Actor | undefined, capability: string | undefined): Promise<Party> {
    if (actor) {
      if (actor.kind !== 'customer') throw new RoleDenied()
      return { principal: actor.principal }
    }
    const held = capability ? await this.capabilities.resolve(capability.slice(0, 500)) : null
    if (!held)
      throw new DomainError(
        'unauthenticated',
        'CAPABILITY_REQUIRED',
        'Sign in or use your request capability',
      )
    return { guest: held.request }
  }
  private done(out: FeeOfferOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw feeOfferRefusal(out.outcome)
  }
  async list(actor: Actor, page: Page, filters: FeeOfferFilters) {
    const r = await this.staff(actor, 'get_fee_offers')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...o }) => o),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(feeOfferListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.staff(actor, 'get_fee_offers_id')
    const o = await this.store.find(id, actor.principal, r)
    if (!o) throw new FeeOfferNotFound()
    return o
  }
  async summary(actor: Actor | undefined, capability: string | undefined, id: string) {
    const who = await this.party(actor, capability)
    const s = await this.store.summary(id, who)
    if (!s) throw new FeeOfferNotFound()
    return s
  }
  async review(actor: Actor, id: string, v: Review, version: number, ctx: Ctx) {
    const reach = await this.staff(actor, 'post_fee_offers_id_review')
    return this.done(
      await this.store.review({
        id,
        value: v,
        version,
        principal: actor.principal,
        reach,
        key: ctx.key,
        requestHash: hash([
          'post_fee_offers_id_review',
          actor.principal,
          id,
          String(version),
          JSON.stringify(v),
        ]),
        correlation: ctx.correlation,
      }),
    )
  }
  async publish(actor: Actor, id: string, version: number, ctx: Ctx) {
    const reach = await this.staff(actor, 'post_fee_offers_id_publish')
    return this.done(
      await this.store.publish({
        id,
        version,
        principal: actor.principal,
        reach,
        key: ctx.key,
        requestHash: hash(['post_fee_offers_id_publish', actor.principal, id, String(version)]),
        correlation: ctx.correlation,
      }),
    )
  }
  async accept(
    actor: Actor | undefined,
    capability: string | undefined,
    id: string,
    v: { revision: number; challenge?: string; code?: string },
    ctx: Ctx,
  ) {
    const who = await this.party(actor, capability)
    return this.done(
      await this.store.accept({
        id,
        who,
        revision: v.revision,
        challenge: v.challenge,
        matches: (cid, stored) => !!v.code && sameDigest(codeDigest(cid, v.code), stored),
        key: ctx.key,
        // The code never reaches replay history.
        requestHash: hash([
          'post_fee_offers_id_accept',
          JSON.stringify(who),
          id,
          String(v.revision),
          v.challenge ?? '',
        ]),
        correlation: ctx.correlation,
      }),
    )
  }
  async decline(
    actor: Actor | undefined,
    capability: string | undefined,
    id: string,
    v: { revision: number; reason?: string },
    ctx: Ctx,
  ) {
    const who = await this.party(actor, capability)
    return this.done(
      await this.store.decline({
        id,
        who,
        revision: v.revision,
        reason: v.reason,
        key: ctx.key,
        requestHash: hash([
          'post_fee_offers_id_decline',
          JSON.stringify(who),
          id,
          String(v.revision),
          v.reason ?? '',
        ]),
        correlation: ctx.correlation,
      }),
    )
  }
}
