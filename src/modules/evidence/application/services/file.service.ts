import { FILE_REFUSALS, FileNotFound, fileRefusal } from '../../domain/errors/evidence.errors'
import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Capabilities } from '../../../identity/application/ports/capability.port'
import type { Actor } from '../../../../shared/actor'
import { DomainError, RoleDenied } from '../../../../shared/errors'
import { EXPORT_REPORTS } from '../../domain/rules/export.rules'
import { GRANT_MINUTES, type FileStart } from '../../domain/rules/file.rules'
import { viaStorage, type ObjectStorage } from '../ports/storage.port'
import { FileCaller, FilePort } from '../ports/file.port'
const expiry = () => new Date(Date.now() + GRANT_MINUTES * 60_000)
/** Upload grants and clean-only downloads. FilePort stay quarantined until a scan clears them. */
export class FileService {
  constructor(
    private readonly store: FilePort,
    private readonly auth: Authorizer,
    private readonly capabilities: Capabilities,
    private readonly storage: ObjectStorage,
  ) {}
  /** Guests are allowed only where `guestOk`. Staff need a grant for the operation. */
  private async caller(
    actor: Actor | undefined,
    capability: string | undefined,
    operation: string,
    guestOk: boolean,
  ): Promise<FileCaller> {
    if (actor) {
      if (actor.kind === 'customer')
        return {
          guest: false,
          principal: actor.principal,
          customer: true,
          all: false,
          department: false,
          assigned: false,
        }
      const scopes: Scope[] = await this.auth.scopes(actor.principal, operation)
      if (scopes.length === 0) throw new RoleDenied()
      return {
        guest: false,
        principal: actor.principal,
        customer: false,
        all: scopes.includes('organization'),
        department: scopes.includes('department'),
        assigned: scopes.includes('own') || scopes.includes('assigned'),
      }
    }
    const held = guestOk && capability ? await this.capabilities.resolve(capability) : null
    if (!held)
      throw new DomainError('unauthenticated', 'UNAUTHENTICATED', 'Sign in or use a request capability')
    return { guest: true, request: held.request }
  }
  private refuse(out: { outcome: string }): never {
    throw fileRefusal(out.outcome)
  }
  /**
   * A generated report belongs to the one who asked for it, and only while that person still holds the rights
   * the export needed. Being the uploader or having wide reach is not enough: a revoked user is refused.
   */
  private async exportRecheck(principal: string, id: string) {
    const job = await this.store.exportOf(id)
    if (!job) return
    if (job.requester !== principal) throw fileRefusal('not_found')
    if (job.state !== 'ready' || (job.expires && Date.parse(job.expires) <= Date.now()))
      throw fileRefusal('not_found')
    for (const op of ['post_exports', EXPORT_REPORTS[job.report]])
      if (!(await this.auth.scopes(principal, op)).length) throw new RoleDenied()
  }
  private hash(parts: string[]) {
    return createHash('sha256').update(parts.join('\n')).digest('hex')
  }
  private who(c: FileCaller) {
    return c.guest ? 'guest:' + c.request : c.principal
  }
  async start(
    actor: Actor | undefined,
    capability: string | undefined,
    v: FileStart,
    ctx: { key: string; id: string; correlation: string },
  ) {
    const caller = await this.caller(actor, capability, 'post_files_start', true)
    if (caller.guest && v.target !== undefined && v.target !== caller.request) throw new FileNotFound()
    const out = await this.store.start({
      id: ctx.id,
      objectKey: 'uploads/' + ctx.id,
      value: v,
      caller,
      key: ctx.key,
      requestHash: this.hash(['post_files_start', this.who(caller), JSON.stringify(v)]),
      correlation: ctx.correlation,
    })
    if (out.outcome !== 'done' && out.outcome !== 'replay') this.refuse(out)
    // A replay gets a fresh grant for the same file. A grant is never kept in replay history.
    const id = out.value.id
    const meta = await this.store.meta(id, caller)
    if (!meta) throw new FileNotFound()
    if (meta.state !== 'pending')
      throw new DomainError('conflict', 'INVALID_STATE', FILE_REFUSALS.invalid_state[2])
    const expires = expiry()
    const url = await viaStorage(() =>
      this.storage.uploadGrant({
        key: meta.object_key,
        media_type: meta.media_type,
        bytes: meta.bytes,
        checksum: meta.checksum,
        expires,
      }),
    )
    return { asset_id: id, upload_url: url, expires_at: expires.toISOString() }
  }
  async complete(
    actor: Actor | undefined,
    capability: string | undefined,
    id: string,
    checksum: string,
    ctx: { key: string; correlation: string },
  ) {
    const caller = await this.caller(actor, capability, 'post_files_id_complete', true)
    const meta = await this.store.meta(id, caller)
    if (!meta) throw new FileNotFound()
    // Only a file still waiting is inspected. Anything else goes to the store, which replays or refuses it.
    if (meta.state === 'pending') {
      if (checksum !== meta.checksum)
        throw new DomainError(
          'invalid',
          'CHECKSUM_MISMATCH',
          'The checksum differs from the one declared at the start',
        )
      // Bytes are verified against what storage really holds, not what the client says.
      const seen = await viaStorage(() => this.storage.inspect(meta.object_key))
      if (!seen) throw new DomainError('invalid', 'UPLOAD_MISSING', 'No uploaded file was found')
      if (
        Number(seen.bytes) !== Number(meta.bytes) ||
        seen.checksum !== meta.checksum ||
        seen.media_type !== meta.media_type
      )
        throw new DomainError(
          'invalid',
          'UPLOAD_MISMATCH',
          'The uploaded file does not match what was declared',
        )
    }
    const out = await this.store.complete({
      id,
      caller,
      key: ctx.key,
      requestHash: this.hash(['post_files_id_complete', this.who(caller), id, checksum]),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.value
    return this.refuse(out)
  }
  async status(actor: Actor | undefined, capability: string | undefined, id: string) {
    const caller = await this.caller(actor, capability, 'get_files_id_status', true)
    const s = await this.store.status(id, caller)
    if (!s) throw new FileNotFound()
    return s
  }
  async access(actor: Actor | undefined, id: string) {
    const caller = await this.caller(actor, undefined, 'get_files_id_access', false)
    if (caller.guest) throw new DomainError('unauthenticated', 'UNAUTHENTICATED', 'Sign in')
    const out = await this.store.access(id, caller)
    if (out.outcome !== 'done') this.refuse(out)
    await this.exportRecheck(caller.principal, id)
    const expires = expiry()
    const url = await viaStorage(() =>
      this.storage.accessGrant({
        key: (out as { value: { object_key: string } }).value.object_key,
        expires,
      }),
    )
    return { url, expires_at: expires.toISOString() }
  }
}
