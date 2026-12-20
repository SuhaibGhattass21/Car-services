import { syncRefusal } from '../../domain/errors/evidence.errors'
import { createHash } from 'node:crypto'
import type { Authorizer } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import type { SyncEvent } from '../../domain/rules/sync.rules'
import { SyncPort } from '../ports/sync.port'
/** Replays evidence that staff captured offline against the tasks they hold. It never changes a task's state. */
export class SyncService {
  constructor(
    private readonly store: SyncPort,
    private readonly auth: Authorizer,
  ) {}
  async run(actor: Actor, events: SyncEvent[], ctx: { key: string; correlation: string }) {
    if (
      actor.kind === 'customer' ||
      (await this.auth.scopes(actor.principal, 'post_sync_field')).length === 0
    )
      throw new RoleDenied()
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
    throw syncRefusal(out.outcome)
  }
}
