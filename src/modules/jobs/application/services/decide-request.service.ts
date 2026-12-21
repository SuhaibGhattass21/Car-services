import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { decideRequestRefusal } from '../../domain/errors/jobs.errors'
import type { RequestDecision } from '../../domain/rules/request-decide.rules'
import type { RequestDecidePort } from '../ports/decide-request.port'

/** Operations reviews a classified request: accept it for fee setting, or decline it with a reason. */
export class RequestDecideService {
  constructor(
    private readonly store: RequestDecidePort,
    private readonly auth: Authorizer,
  ) {}
  async decide(
    actor: Actor,
    request: string,
    version: number,
    v: RequestDecision,
    ctx: { key: string; correlation: string },
  ) {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, 'post_requests_id_decide')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
    const out = await this.store.decide({
      request,
      version,
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(
          ['post_requests_id_decide', actor.principal, request, String(version), JSON.stringify(v)].join(
            '\n',
          ),
        )
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw decideRequestRefusal(out.outcome)
  }
}
