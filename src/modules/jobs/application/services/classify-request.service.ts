import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { classifyRequestRefusal } from '../../domain/errors/jobs.errors'
import type { Classification } from '../../domain/rules/request-classify.rules'
import type { RequestClassifyPort } from '../ports/classify-request.port'

/** Customer Service saves the intake and hands the request to Operations review as a departmental task. */
export class RequestClassifyService {
  constructor(
    private readonly store: RequestClassifyPort,
    private readonly auth: Authorizer,
  ) {}
  async classify(
    actor: Actor,
    request: string,
    version: number,
    v: Classification,
    ctx: { key: string; correlation: string },
  ) {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, 'post_requests_id_classify')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
    const out = await this.store.classify({
      request,
      version,
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(
          [
            'post_requests_id_classify',
            actor.principal,
            request,
            String(version),
            JSON.stringify(v),
          ].join('\n'),
        )
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw classifyRequestRefusal(out.outcome)
  }
}
