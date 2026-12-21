import { mergeRefusal } from '../../domain/errors/customers.errors'
import { createHash } from 'node:crypto'
import { requireScope, type Authorizer } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import type { ReferenceMerge } from '../../domain/rules/reference-merge.rules'
import { ReferenceMergePort } from '../ports/reference-merge.port'
/** Folds a duplicate controlled value into the one that survives. Super Admin only. */
export class ReferenceMergeService {
  constructor(
    private readonly store: ReferenceMergePort,
    private readonly auth: Authorizer,
  ) {}
  async merge(
    actor: Actor,
    id: string,
    v: ReferenceMerge,
    version: number,
    ctx: { key: string; correlation: string },
  ) {
    await requireScope(this.auth, actor, 'post_references_id_merge', 'organization')
    const out = await this.store.merge({
      id,
      value: v,
      version,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(
          ['post_references_id_merge', actor.principal, id, String(version), JSON.stringify(v)].join(
            '\n',
          ),
        )
        .digest('hex'),
      actor: actor.principal,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw mergeRefusal(out.outcome)
  }
}
