import { requestDelegationRefusal } from '../../domain/errors/customers.errors'
import { createHash } from 'node:crypto'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import type { RequestDelegation } from '../../domain/rules/request-delegation.rules'
import { RequestDelegationPort } from '../ports/request-delegation.port'
/** An owner binds one representative to one of their requests, and to the job that comes from it. */
export class RequestDelegationService {
  constructor(private readonly store: RequestDelegationPort) {}
  async delegate(
    actor: Actor,
    request: string,
    v: RequestDelegation,
    version: number,
    ctx: { key: string; id: string; correlation: string },
  ) {
    if (actor.kind !== 'customer') throw new RoleDenied()
    const out = await this.store.delegate({
      request,
      value: v,
      version,
      id: ctx.id,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(
          [
            'post_requests_id_delegate',
            actor.principal,
            request,
            String(version),
            JSON.stringify(v),
          ].join('\n'),
        )
        .digest('hex'),
      actor: actor.principal,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw requestDelegationRefusal(out.outcome)
  }
}
