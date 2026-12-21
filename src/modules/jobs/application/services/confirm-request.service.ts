import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { DomainError, RoleDenied } from '../../../../shared/errors'
import { confirmRequestRefusal } from '../../domain/errors/jobs.errors'
import type { RequestConfirmPort } from '../ports/confirm-request.port'

/** Operations converts a request into one job with pending work orders, once every gate is satisfied. */
export class RequestConfirmService {
  constructor(
    private readonly store: RequestConfirmPort,
    private readonly auth: Authorizer,
  ) {}
  async confirm(
    actor: Actor,
    request: string,
    version: number,
    ctx: { key: string; correlation: string },
  ) {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, 'post_requests_id_confirm')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
    const out = await this.store.confirm({
      request,
      version,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_requests_id_confirm', actor.principal, request, String(version)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    if (out.outcome === 'blocked')
      throw new DomainError(
        'conflict',
        'CONVERSION_BLOCKED',
        `The request cannot become a job yet: ${out.blockers.join(', ')}`,
      )
    throw confirmRequestRefusal(out.outcome)
  }
}
