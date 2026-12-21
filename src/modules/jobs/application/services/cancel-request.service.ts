import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { cancelRequestRefusal } from '../../domain/errors/jobs.errors'
import type { Cancellation } from '../../domain/rules/request-cancel.rules'
import type { RequestCancelPort } from '../ports/cancel-request.port'

/**
 * Cancels a request before a job exists. The owner or Operations may do it. Once a job exists the
 * request stays and the job is terminated instead, so settlement is reviewed.
 */
export class RequestCancelService {
  constructor(
    private readonly store: RequestCancelPort,
    private readonly auth: Authorizer,
  ) {}
  async cancel(
    actor: Actor,
    request: string,
    version: number,
    v: Cancellation,
    ctx: { key: string; correlation: string },
  ) {
    const byCustomer = actor.kind === 'customer'
    const scopes: Scope[] = byCustomer
      ? []
      : await this.auth.scopes(actor.principal, 'post_requests_id_cancel')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!byCustomer && !reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
    const out = await this.store.cancel({
      request,
      version,
      value: v,
      principal: actor.principal,
      byCustomer,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(
          ['post_requests_id_cancel', actor.principal, request, String(version), v.reason].join('\n'),
        )
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw cancelRequestRefusal(out.outcome)
  }
}
