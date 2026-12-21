import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { RequestNotFound } from '../../domain/errors/jobs.errors'
import type { RequestConversionPort } from '../ports/request-conversion.port'

/**
 * Says whether a request can become a job and what is still missing. Blockers are codes only, so
 * Operations never sees payment amounts or proofs.
 */
export class RequestConversionService {
  constructor(
    private readonly store: RequestConversionPort,
    private readonly auth: Authorizer,
  ) {}
  async read(actor: Actor, request: string) {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, 'get_requests_id_conversion')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
    const out = await this.store.read(request, actor.principal, reach)
    if (out === 'not_found') throw new RequestNotFound()
    return out
  }
}
