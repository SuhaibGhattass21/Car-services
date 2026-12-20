import { createHash } from 'node:crypto'
import type { Authorizer } from '../../identity/application/authorize'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import type { SyncEvent, SyncResult } from '../domain/sync'

export type SyncOutcome =
  { outcome: 'done' | 'replay'; results: SyncResult[] } | { outcome: 'conflict' | 'not_found' }
export interface Syncs {
  run(i: {
    principal: string
    session: string
    events: SyncEvent[]
    key: string
    requestHash: string
    correlation: string
  }): Promise<SyncOutcome>
}
const REFUSALS: Record<string, [404 | 409, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Staff record not found'],
}
/** Replays evidence that staff captured offline against the tasks they hold. It never changes a task's state. */
export class SyncService {
  constructor(
    private readonly store: Syncs,
    private readonly auth: Authorizer,
  ) {}
  async run(actor: Actor, events: SyncEvent[], ctx: { key: string; correlation: string }) {
    if (
      actor.kind === 'customer' ||
      (await this.auth.scopes(actor.principal, 'post_sync_field')).length === 0
    )
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    const out = await this.store.run({
      principal: actor.principal,
      session: actor.session,
      events,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_sync_field', actor.principal, JSON.stringify(events)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return { results: out.results }
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
