import { createHash } from 'node:crypto'
import { randomUUID } from 'node:crypto'
import type { Authorizer } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import type { NewEmergency } from '../domain/emergency'

export type CallCenterRefusal = 'conflict' | 'invalid_service' | 'invalid_reference'
export type CallCenterOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: CallCenterRefusal }
export interface CallCenterEmergencies {
  create(i: {
    value: NewEmergency
    id: string
    actor: string
    key: string
    requestHash: string
    correlation: string
  }): Promise<CallCenterOutcome>
}
const REFUSALS: Record<CallCenterRefusal, [409 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  invalid_service: [422, 'INVALID_SERVICES', 'Choose emergency services that are offered'],
  invalid_reference: [422, 'INVALID_REFERENCE', 'Check the make, model and plate'],
}
/** Call center staff log an emergency for a caller. The contact is verified separately, and no fee is confirmed here. */
export class CallCenterService {
  constructor(
    private readonly store: CallCenterEmergencies,
    private readonly auth: Authorizer,
  ) {}
  async create(actor: Actor, v: NewEmergency, ctx: { key: string; correlation: string }) {
    const scopes =
      actor.kind === 'customer'
        ? []
        : await this.auth.scopes(actor.principal, 'post_call_center_emergencies')
    if (actor.kind === 'customer' || scopes.length === 0)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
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
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
