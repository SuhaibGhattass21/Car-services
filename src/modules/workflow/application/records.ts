import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import type { Archive, MetadataChange } from '../domain/record'

/** Whose staff records the caller may edit: all, their department, themselves, or their direct reports. */
export type RecordReach = { all: boolean; department: boolean; own: boolean; related: boolean }
export type RecordOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | { outcome: 'conflict' | 'not_found' | 'stale' | 'invalid_state' | 'in_use' | 'no_change' }
export interface Records {
  archive(i: {
    id: string
    value: Archive
    version: number
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<RecordOutcome>
  metadata(i: {
    id: string
    value: MetadataChange
    version: number
    key: string
    requestHash: string
    actor: string
    reach: RecordReach
    correlation: string
  }): Promise<RecordOutcome>
}
const REFUSALS: Record<string, [404 | 409 | 412 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Record not found'],
  stale: [412, 'STALE_VERSION', 'The record changed since you read it'],
  invalid_state: [409, 'INVALID_STATE', 'The record is already archived'],
  in_use: [409, 'RECORD_IN_USE', 'Active records still depend on this one'],
  no_change: [422, 'NO_CHANGE', 'Nothing would change'],
}
/** Archiving and directory edits for supported master data. */
export class RecordService {
  constructor(
    private readonly store: Records,
    private readonly auth: Authorizer,
  ) {}
  private async scopes(actor: Actor, operation: string) {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    if (scopes.length === 0) throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    return scopes
  }
  private done(out: RecordOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
  private hash(parts: string[]) {
    return createHash('sha256').update(parts.join('\n')).digest('hex')
  }
  async archive(
    actor: Actor,
    id: string,
    v: Archive,
    version: number,
    ctx: { key: string; correlation: string },
  ) {
    const scopes = await this.scopes(actor, 'post_records_id_archive')
    if (!scopes.includes('organization'))
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    return this.done(
      await this.store.archive({
        id,
        value: v,
        version,
        key: ctx.key,
        requestHash: this.hash([
          'post_records_id_archive',
          actor.principal,
          id,
          String(version),
          JSON.stringify(v),
        ]),
        actor: actor.principal,
        correlation: ctx.correlation,
      }),
    )
  }
  async metadata(
    actor: Actor,
    id: string,
    v: MetadataChange,
    version: number,
    ctx: { key: string; correlation: string },
  ) {
    const scopes = await this.scopes(actor, 'patch_records_id_metadata')
    const reach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      own: scopes.includes('own') || scopes.includes('assigned'),
      related: scopes.includes('related'),
    }
    // Shared labels belong to the whole organization. Only staff details have a narrower reach.
    if (v.target_type !== 'staff' && !reach.all)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    return this.done(
      await this.store.metadata({
        id,
        value: v,
        version,
        key: ctx.key,
        requestHash: this.hash([
          'patch_records_id_metadata',
          actor.principal,
          id,
          String(version),
          JSON.stringify(v),
        ]),
        actor: actor.principal,
        reach,
        correlation: ctx.correlation,
      }),
    )
  }
}
