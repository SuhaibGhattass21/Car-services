import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { triageRequestRefusal } from '../../domain/errors/jobs.errors'
import type { RequestTriage } from '../../domain/rules/request-triage.rules'
import type { RequestTriagePort } from '../ports/triage-request.port'

/** Operations records the contact outcome on a request: verification, hazard and notes. */
export class RequestTriageService {
  constructor(
    private readonly store: RequestTriagePort,
    private readonly auth: Authorizer,
  ) {}
  async record(
    actor: Actor,
    request: string,
    version: number,
    v: RequestTriage,
    ctx: { key: string; correlation: string },
  ) {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, 'post_requests_id_triage')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
    const out = await this.store.record({
      request,
      version,
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(
          ['post_requests_id_triage', actor.principal, request, String(version), JSON.stringify(v)].join(
            '\n',
          ),
        )
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw triageRequestRefusal(out.outcome)
  }
}
