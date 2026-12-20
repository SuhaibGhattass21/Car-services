import { RoleDenied } from '../../../../shared/errors'
import { recordRefusal } from '../../domain/errors/workflow.errors'
import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import type { Archive, MetadataChange } from '../../domain/rules/record.rules'
import { RecordOutcome, RecordPort } from '../ports/record.port'
/** Archiving and directory edits for supported master data. */
export class RecordService {
  constructor(
    private readonly store: RecordPort,
    private readonly auth: Authorizer,
  ) {}
  private async scopes(actor: Actor, operation: string) {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    if (scopes.length === 0) throw new RoleDenied()
    return scopes
  }
  private done(out: RecordOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw recordRefusal(out.outcome)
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
    if (!scopes.includes('organization')) throw new RoleDenied()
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
    if (v.target_type !== 'staff' && !reach.all) throw new RoleDenied()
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
