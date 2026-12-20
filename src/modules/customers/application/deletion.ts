import { createHash } from 'node:crypto'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import type { Deletion, DeletionRequest } from '../domain/deletion'

export type DeletionOutcome =
  { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: 'conflict' | 'pending' | 'no_customer' }
export interface Deletions {
  current(principal: string): Promise<Deletion | null>
  request(i: {
    value: DeletionRequest
    id: string
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<DeletionOutcome>
}
const REFUSALS: Record<'conflict' | 'pending' | 'no_customer', [403 | 409, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  pending: [409, 'DELETION_PENDING', 'A deletion request is already being reviewed'],
  no_customer: [403, 'ROLE_DENIED', 'You are not allowed to do this'],
}
/** A customer asks to close their account. Only an administrative review can act on it. */
export class DeletionService {
  constructor(private readonly store: Deletions) {}
  private customer(actor: Actor) {
    if (actor.kind !== 'customer') throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
  }
  async current(actor: Actor) {
    this.customer(actor)
    const d = await this.store.current(actor.principal)
    if (!d) throw new Denied(404, 'NOT_FOUND', 'There is no deletion request')
    return d
  }
  async request(
    actor: Actor,
    v: DeletionRequest,
    ctx: { key: string; id: string; correlation: string },
  ) {
    this.customer(actor)
    const out = await this.store.request({
      value: v,
      id: ctx.id,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_me_deletion', actor.principal, JSON.stringify(v)].join('\n'))
        .digest('hex'),
      actor: actor.principal,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
