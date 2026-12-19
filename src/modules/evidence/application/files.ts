import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Capabilities } from '../../identity/application/capabilities'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { GRANT_MINUTES, type FileStart } from '../domain/file'
import { viaStorage, type ObjectStorage } from './storage'

/** Who is calling: a signed-in person, or a guest holding a capability for one request. */
export type FileCaller =
  | {
      guest: false
      principal: string
      customer: boolean
      all: boolean
      department: boolean
      assigned: boolean
    }
  | { guest: true; request: string }
export type FileMeta = {
  id: string
  version: number
  state: string
  object_key: string
  media_type: string
  bytes: number
  checksum: string
}
export type FileOutcome<T> =
  | { outcome: 'done' | 'replay'; value: T }
  | {
      outcome:
        | 'conflict'
        | 'not_found'
        | 'invalid_state'
        | 'bad_previous'
        | 'too_many'
        | 'restricted'
        | 'not_clean'
    }
export interface Files {
  start(i: {
    id: string
    objectKey: string
    value: FileStart
    caller: FileCaller
    key: string
    requestHash: string
    correlation: string
  }): Promise<FileOutcome<{ id: string }>>
  meta(id: string, caller: FileCaller): Promise<FileMeta | null>
  complete(i: {
    id: string
    caller: FileCaller
    key: string
    requestHash: string
    correlation: string
  }): Promise<FileOutcome<Receipt>>
  status(id: string, caller: FileCaller): Promise<{ id: string; state: string } | null>
  access(
    id: string,
    caller: Extract<FileCaller, { guest: false }>,
  ): Promise<FileOutcome<{ object_key: string }>>
}
const REFUSALS: Record<string, [403 | 404 | 409 | 422 | 429, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'File not found'],
  invalid_state: [409, 'INVALID_STATE', 'The file is not waiting for an upload'],
  bad_previous: [422, 'INVALID_PREVIOUS', 'The earlier revision must be your own uploaded file'],
  too_many: [429, 'TOO_MANY_UPLOADS', 'Finish or wait for your open uploads first'],
  restricted: [403, 'FILE_RESTRICTED', 'This upload is not allowed here'],
  not_clean: [422, 'NOT_CLEAN', 'The file has not passed its safety check'],
}
const expiry = () => new Date(Date.now() + GRANT_MINUTES * 60_000)
/** Upload grants and clean-only downloads. Files stay quarantined until a scan clears them. */
export class FileService {
  constructor(
    private readonly store: Files,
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
      if (scopes.length === 0) throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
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
    if (!held) throw new Denied(401, 'UNAUTHENTICATED', 'Sign in or use a request capability')
    return { guest: true, request: held.request }
  }
  private refuse(out: { outcome: string }): never {
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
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
    if (caller.guest && v.target !== undefined && v.target !== caller.request)
      throw new Denied(404, 'NOT_FOUND', 'File not found')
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
    if (!meta) throw new Denied(404, 'NOT_FOUND', 'File not found')
    if (meta.state !== 'pending') throw new Denied(409, 'INVALID_STATE', REFUSALS.invalid_state[2])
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
    if (!meta) throw new Denied(404, 'NOT_FOUND', 'File not found')
    // Only a file still waiting is inspected. Anything else goes to the store, which replays or refuses it.
    if (meta.state === 'pending') {
      if (checksum !== meta.checksum)
        throw new Denied(
          422,
          'CHECKSUM_MISMATCH',
          'The checksum differs from the one declared at the start',
        )
      // Bytes are verified against what storage really holds, not what the client says.
      const seen = await viaStorage(() => this.storage.inspect(meta.object_key))
      if (!seen) throw new Denied(422, 'UPLOAD_MISSING', 'No uploaded file was found')
      if (
        Number(seen.bytes) !== Number(meta.bytes) ||
        seen.checksum !== meta.checksum ||
        seen.media_type !== meta.media_type
      )
        throw new Denied(422, 'UPLOAD_MISMATCH', 'The uploaded file does not match what was declared')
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
    if (!s) throw new Denied(404, 'NOT_FOUND', 'File not found')
    return s
  }
  async access(actor: Actor | undefined, id: string) {
    const caller = await this.caller(actor, undefined, 'get_files_id_access', false)
    if (caller.guest) throw new Denied(401, 'UNAUTHENTICATED', 'Sign in')
    const out = await this.store.access(id, caller)
    if (out.outcome !== 'done') this.refuse(out)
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
