import { callCenterRefusal } from '../../domain/errors/jobs.errors'
import { createHash } from 'node:crypto'
import { randomUUID } from 'node:crypto'
import type { Authorizer } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import type { NewEmergency } from '../../domain/rules/emergency.rules'
import { CallCenterPort } from '../ports/call-center.port'
/** Call center staff log an emergency for a caller. The contact is verified separately, and no fee is confirmed here. */
export class CallCenterService {
  constructor(
    private readonly store: CallCenterPort,
    private readonly auth: Authorizer,
  ) {}
  async create(actor: Actor, v: NewEmergency, ctx: { key: string; correlation: string }) {
    const scopes =
      actor.kind === 'customer'
        ? []
        : await this.auth.scopes(actor.principal, 'post_call_center_emergencies')
    if (actor.kind === 'customer' || scopes.length === 0) throw new RoleDenied()
    const out = await this.store.create({
      value: v,
      id: randomUUID(),
      actor: actor.principal,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_call_center_emergencies', actor.principal, JSON.stringify(v)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw callCenterRefusal(out.outcome)
  }
}
