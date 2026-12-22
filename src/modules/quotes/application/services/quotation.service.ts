import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { codeDigest, sameDigest } from '../../../identity/domain/rules/credentials.rules'
import { QUOTATION_REFUSALS, refusalOf } from '../../domain/errors/quotes.errors'
import {
  quotationListing,
  type Accept,
  type Decline,
  type QuotationFilter,
  type StaffAction,
} from '../../domain/rules/quotation.rules'
import type { QuotationPort } from '../ports/quotation.port'
import type { QuoteReach } from '../ports/estimate-input.port'

const OPERATION: Record<StaffAction['type'], string> = {
  submit: 'post_quotations_id_submit',
  review: 'post_quotations_id_review',
  publish: 'post_quotations_id_publish',
  discount: 'post_quotations_id_discount',
  expire: 'post_quotations_id_expire',
  invalidate: 'post_quotations_id_invalidate',
}
const hash = (...parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
const NOT_FOUND = () => refusalOf(QUOTATION_REFUSALS, 'not_found')

/** Finance, Technical and Operations move a quotation to the customer. The customer accepts or declines it. */
export class QuotationService {
  constructor(
    private readonly store: QuotationPort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<QuoteReach> {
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
  async list(actor: Actor, f: QuotationFilter, page: Page) {
    const r = await this.reach(actor, 'get_quotations')
    const rows = await this.store.list(f, { ...page, limit: page.limit + 1 }, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...x }) => x),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(quotationListing(f), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const out = await this.store.read(id, actor.principal, await this.reach(actor, 'get_quotations_id'))
    if (!out) throw NOT_FOUND()
    return out
  }
  async publication(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_quotations_id_publication')
    const out = await this.store.publication(id, actor.principal, r)
    if (!out) throw NOT_FOUND()
    return out
  }
  async customerView(actor: Actor, id: string) {
    if (actor.kind !== 'customer') throw new RoleDenied()
    const out = await this.store.customerView(id, actor.principal)
    if (!out) throw NOT_FOUND()
    return out
  }
  async act(
    actor: Actor,
    id: string,
    version: number | undefined,
    action: StaffAction,
    ctx: { key: string; correlation: string },
  ) {
    const reach = await this.reach(actor, OPERATION[action.type])
    const out = await this.store.act({
      id,
      version,
      action,
      reach,
      principal: actor.principal,
      key: ctx.key,
      requestHash: hash(action.type, actor.principal, id, String(version), JSON.stringify(action)),
      correlation: ctx.correlation,
    })
    return this.result(out)
  }
  async accept(actor: Actor, id: string, v: Accept, ctx: { key: string; correlation: string }) {
    if (actor.kind !== 'customer') throw new RoleDenied()
    const out = await this.store.accept({
      id,
      revision: v.revision,
      digest: v.digest,
      challenge: v.challenge,
      // The code never reaches replay history. The key binds to the quotation, revision, digest and challenge.
      matches: (cid, stored) => sameDigest(codeDigest(cid, v.code), stored),
      principal: actor.principal,
      key: ctx.key,
      requestHash: hash('accept', actor.principal, id, String(v.revision), v.digest, v.challenge),
      correlation: ctx.correlation,
    })
    return this.result(out)
  }
  async decline(actor: Actor, id: string, v: Decline, ctx: { key: string; correlation: string }) {
    if (actor.kind !== 'customer') throw new RoleDenied()
    const out = await this.store.decline({
      id,
      revision: v.revision,
      reason: v.reason,
      principal: actor.principal,
      key: ctx.key,
      requestHash: hash('decline', actor.principal, id, String(v.revision), v.reason ?? ''),
      correlation: ctx.correlation,
    })
    return this.result(out)
  }
  private result(out: { outcome: string }) {
    if (out.outcome === 'done' || out.outcome === 'replay')
      return (out as unknown as { receipt: { version: number } }).receipt
    throw refusalOf(QUOTATION_REFUSALS, out.outcome)
  }
}
