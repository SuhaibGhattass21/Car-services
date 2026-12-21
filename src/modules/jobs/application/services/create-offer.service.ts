import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { createOfferRefusal } from '../../domain/errors/jobs.errors'
import type { NewOffer } from '../../domain/rules/offer-create.rules'
import type { CreateOfferPort } from '../ports/create-offer.port'

/** Operations drafts the next fee offer on a request that has been accepted for fee setting. */
export class CreateOfferService {
  constructor(
    private readonly store: CreateOfferPort,
    private readonly auth: Authorizer,
  ) {}
  async create(
    actor: Actor,
    request: string,
    version: number,
    v: NewOffer,
    ctx: { key: string; correlation: string },
  ) {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, 'post_requests_id_offers')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
    const out = await this.store.create({
      request,
      version,
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(
          ['post_requests_id_offers', actor.principal, request, String(version), JSON.stringify(v)].join(
            '\n',
          ),
        )
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw createOfferRefusal(out.outcome)
  }
}
