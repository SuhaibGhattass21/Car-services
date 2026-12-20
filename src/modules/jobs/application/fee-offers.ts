import { createHash } from 'node:crypto'
import type { Capabilities } from '../../identity/application/capabilities'
import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { codeDigest, sameDigest } from '../../identity/domain/credentials'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import {
  feeOfferListing,
  type FeeOffer,
  type FeeOfferFilters,
  type OfferSummary,
  type Review,
} from '../domain/fee-offer'

export type FeeOfferReach = { all: boolean; department: boolean; assigned: boolean }
/** Who is acting on an offer: a registered customer, or a guest holding a request-only capability. */
export type Party = { principal: string } | { guest: string }
export type FeeOfferRefusal =
  | 'conflict'
  | 'not_found'
  | 'stale'
  | 'invalid_state'
  | 'request_closed'
  | 'stale_revision'
  | 'self_approval'
  | 'invalid_charges'
  | 'invalid_deposit'
  | 'account_required'
  | 'code_required'
  | 'invalid_code'
export type FeeOfferOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: FeeOfferRefusal }
type Ctx = { key: string; correlation: string }
type Base = { id: string; key: string; requestHash: string; correlation: string }
export interface FeeOffers {
  list(
    p: Page & { limit: number },
    f: FeeOfferFilters,
    self: string,
    r: FeeOfferReach,
  ): Promise<(FeeOffer & { mark: string })[]>
  find(id: string, self: string, r: FeeOfferReach): Promise<FeeOffer | null>
  summary(id: string, who: Party): Promise<OfferSummary | null>
  review(
    i: Base & { value: Review; version: number; principal: string; reach: FeeOfferReach },
  ): Promise<FeeOfferOutcome>
  publish(
    i: Base & { version: number; principal: string; reach: FeeOfferReach },
  ): Promise<FeeOfferOutcome>
  accept(
    i: Base & {
      who: Party
      revision: number
      challenge?: string
      matches: (id: string, stored: string) => boolean
    },
  ): Promise<FeeOfferOutcome>
  decline(i: Base & { who: Party; revision: number; reason?: string }): Promise<FeeOfferOutcome>
}
const REFUSALS: Record<FeeOfferRefusal, [401 | 403 | 404 | 409 | 412 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Fee offer not found'],
  stale: [412, 'STALE_VERSION', 'The fee offer changed since you read it'],
  invalid_state: [409, 'INVALID_STATE', 'The fee offer is not in a state that allows this'],
  request_closed: [409, 'REQUEST_CLOSED', 'The request is no longer open'],
  stale_revision: [409, 'STALE_REVISION', 'A newer fee offer is current. Read it again'],
  self_approval: [422, 'SELF_APPROVAL', 'A fee offer cannot be approved by the person who proposed it'],
  invalid_charges: [422, 'INVALID_CHARGES', 'Check the charge services'],
  invalid_deposit: [422, 'INVALID_DEPOSIT', 'The deposit cannot be more than the fees'],
  account_required: [403, 'ACCOUNT_REQUIRED', 'Register an account to act on this offer'],
  code_required: [422, 'CODE_REQUIRED', 'Confirm with the code sent to your phone'],
  invalid_code: [401, 'INVALID_CODE', 'The code is invalid or expired'],
}
const hash = (parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
/** Fee offers: Operations proposes, Finance reviews, Operations publishes, the customer or guest decides. */
export class FeeOfferService {
  constructor(
    private readonly store: FeeOffers,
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
    if (!r.all && !r.department && !r.assigned)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    return r
  }
  /** A customer account, or a guest's request-only capability. Staff and contractors are neither. */
  private async party(actor: Actor | undefined, capability: string | undefined): Promise<Party> {
    if (actor) {
      if (actor.kind !== 'customer')
        throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
      return { principal: actor.principal }
    }
    const held = capability ? await this.capabilities.resolve(capability.slice(0, 500)) : null
    if (!held) throw new Denied(401, 'CAPABILITY_REQUIRED', 'Sign in or use your request capability')
    return { guest: held.request }
  }
  private done(out: FeeOfferOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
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
    if (!o) throw new Denied(404, 'NOT_FOUND', 'Fee offer not found')
    return o
  }
  async summary(actor: Actor | undefined, capability: string | undefined, id: string) {
    const who = await this.party(actor, capability)
    const s = await this.store.summary(id, who)
    if (!s) throw new Denied(404, 'NOT_FOUND', 'Fee offer not found')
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
