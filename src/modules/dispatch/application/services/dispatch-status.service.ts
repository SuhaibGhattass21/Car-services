import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { dispatchStatusRefusal } from '../../domain/errors/dispatch.errors'
import type { DispatchStatusChange } from '../../domain/rules/dispatch.rules'
import type { DispatchStatusPort } from '../ports/dispatch-status.port'

/** The crew moves their own dispatch forward; Operations can also step in. */
export class DispatchStatusService {
  constructor(
    private readonly store: DispatchStatusPort,
    private readonly auth: Authorizer,
  ) {}
  async change(
    actor: Actor,
    id: string,
    version: number,
    v: DispatchStatusChange,
    ctx: { key: string; correlation: string },
  ) {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, 'post_dispatches_id_status')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!reach.all && !reach.department && !reach.assigned) throw new RoleDenied()
    const out = await this.store.change({
      id,
      version,
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(
          ['post_dispatches_id_status', actor.principal, id, String(version), JSON.stringify(v)].join(
            '\n',
          ),
        )
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw dispatchStatusRefusal(out.outcome)
  }
}
