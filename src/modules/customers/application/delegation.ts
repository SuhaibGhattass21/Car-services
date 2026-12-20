import { createHash } from 'node:crypto'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import type { Preauthorization } from '../domain/delegation'

export type DelegationRefusal =
  'conflict' | 'not_found' | 'stale' | 'own_phone' | 'exists' | 'limit' | 'revoked'
export type PrepareOutcome =
  { outcome: 'done' | 'replay'; receipt: { authorization: string } } | { outcome: DelegationRefusal }
export type RevokeOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: DelegationRefusal }
export interface Delegations {
  prepare(i: {
    value: Preauthorization
    id: string
    key: string
    requestHash: string
    actor: string
  }): Promise<PrepareOutcome>
  revoke(i: {
    id: string
    version: number
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<RevokeOutcome>
}
const REFUSALS: Record<DelegationRefusal, [404 | 409 | 412 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Not found'],
  stale: [412, 'STALE_VERSION', 'It changed since you read it'],
  own_phone: [422, 'OWN_PHONE', 'You cannot name your own phone as a representative'],
  exists: [
    409,
    'AUTHORIZATION_EXISTS',
    'This person already holds an open authorization for the vehicle',
  ],
  limit: [422, 'AUTHORIZATION_LIMIT', 'Revoke an open authorization before preparing another'],
  revoked: [409, 'ALREADY_REVOKED', 'This authorization is already revoked'],
}
const hash = (parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
/** An owner prepares, and withdraws, what a representative may do. Owners only. */
export class RepresentativeService {
  constructor(private readonly store: Delegations) {}
  private customer(actor: Actor) {
    if (actor.kind !== 'customer') throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
  }
  private fail(out: { outcome: DelegationRefusal }): never {
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
  async prepare(actor: Actor, v: Preauthorization, ctx: { key: string; id: string }) {
    this.customer(actor)
    const out = await this.store.prepare({
      value: v,
      id: ctx.id,
      key: ctx.key,
      requestHash: hash(['post_representatives_prepare', actor.principal, JSON.stringify(v)]),
      actor: actor.principal,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    return this.fail(out as { outcome: DelegationRefusal })
  }
  async revoke(actor: Actor, id: string, version: number, ctx: { key: string; correlation: string }) {
    this.customer(actor)
    const out = await this.store.revoke({
      id,
      version,
      key: ctx.key,
      requestHash: hash(['post_representatives_id_revoke', actor.principal, id, String(version)]),
      actor: actor.principal,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    return this.fail(out as { outcome: DelegationRefusal })
  }
}
