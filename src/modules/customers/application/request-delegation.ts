import { createHash } from 'node:crypto'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import type { RequestDelegation } from '../domain/request-delegation'

export type RequestDelegationRefusal =
  'conflict' | 'not_found' | 'stale' | 'own_phone' | 'not_open' | 'exists' | 'exceeds'
export type RequestDelegationOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: RequestDelegationRefusal }
export interface RequestDelegations {
  delegate(i: {
    request: string
    value: RequestDelegation
    version: number
    id: string
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<RequestDelegationOutcome>
}
const REFUSALS: Record<RequestDelegationRefusal, [404 | 409 | 412 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Request not found'],
  stale: [412, 'STALE_VERSION', 'The request changed since you read it'],
  own_phone: [422, 'OWN_PHONE', 'You cannot name your own phone as a representative'],
  not_open: [409, 'REQUEST_CLOSED', 'This request can no longer take a representative'],
  exists: [409, 'REPRESENTATIVE_EXISTS', 'This request already has a representative'],
  exceeds: [422, 'EXCEEDS_AUTHORIZATION', 'The prepared authorization does not allow this much'],
}
/** An owner binds one representative to one of their requests, and to the job that comes from it. */
export class RequestDelegationService {
  constructor(private readonly store: RequestDelegations) {}
  async delegate(
    actor: Actor,
    request: string,
    v: RequestDelegation,
    version: number,
    ctx: { key: string; id: string; correlation: string },
  ) {
    if (actor.kind !== 'customer') throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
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
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
