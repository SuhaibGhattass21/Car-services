import type { Actor } from '../../../../shared/actor'
import { DomainError, RoleDenied } from '../../../../shared/errors'
import { RequestNotFound } from '../../domain/errors/jobs.errors'
import type { RequestOfferPort } from '../ports/request-offer.port'

/** The fee currently published on the customer's own request, with every component disclosed. */
export class RequestOfferService {
  constructor(private readonly store: RequestOfferPort) {}
  async read(actor: Actor, request: string) {
    if (actor.kind !== 'customer') throw new RoleDenied()
    const o = await this.store.current(request, actor.principal)
    if (o === 'no_request') throw new RequestNotFound()
    if (o === 'none')
      throw new DomainError('not_found', 'NO_OFFER', 'No fee is published on this request')
    return o
  }
}
