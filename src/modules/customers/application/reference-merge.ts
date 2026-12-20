import { createHash } from 'node:crypto'
import { requireScope, type Authorizer } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import type { ReferenceMerge } from '../domain/reference-merge'

export type MergeRefusal =
  'conflict' | 'not_found' | 'stale' | 'same' | 'family' | 'parent' | 'inactive' | 'unique'
export type MergeOutcome = { outcome: 'done' | 'replay'; receipt: Receipt } | { outcome: MergeRefusal }
export interface ReferenceMerges {
  merge(i: {
    id: string
    value: ReferenceMerge
    version: number
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<MergeOutcome>
}
const REFUSALS: Record<MergeRefusal, [404 | 409 | 412 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Reference not found'],
  stale: [412, 'STALE_VERSION', 'The reference changed since you read it'],
  same: [422, 'SAME_REFERENCE', 'A reference cannot be merged into itself'],
  family: [422, 'FAMILY_MISMATCH', 'Both references must belong to the named family'],
  parent: [422, 'PARENT_MISMATCH', 'Both references must sit under the same parent'],
  inactive: [422, 'SURVIVOR_INACTIVE', 'The surviving reference must be active'],
  unique: [409, 'MERGE_CONFLICT', 'Merging would break a unique key'],
}
/** Folds a duplicate controlled value into the one that survives. Super Admin only. */
export class ReferenceMergeService {
  constructor(
    private readonly store: ReferenceMerges,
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
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
