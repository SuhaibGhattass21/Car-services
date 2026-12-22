import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { CREATE_QUOTE_REFUSALS, refusalOf } from '../../domain/errors/quotes.errors'
import { quoteHashOf, type NewQuote } from '../../domain/rules/quote.rules'
import type { QuoteReach } from '../ports/estimate-input.port'
import type { QuotePort } from '../ports/quote.port'

/** Finance prices a job from the authorized inputs and freezes the figures in a draft quotation. */
export class QuoteService {
  constructor(
    private readonly store: QuotePort,
    private readonly auth: Authorizer,
  ) {}
  async create(
    actor: Actor,
    job: string,
    version: number,
    v: NewQuote,
    ctx: { key: string; correlation: string },
  ) {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, 'post_jobs_id_quotes')
    const reach: QuoteReach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
    // Every discount needs Super Admin approval, which is a step of its own after the quotation exists.
    if (v.lines.some((l) => l.discount > 0))
      throw refusalOf(CREATE_QUOTE_REFUSALS, 'discount_needs_approval')
    const out = await this.store.create({
      job,
      version,
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['quotes', actor.principal, job, String(version), quoteHashOf(v)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay')
      return (out as { receipt: { version: number } }).receipt
    throw refusalOf(CREATE_QUOTE_REFUSALS, out.outcome)
  }
}
