import { createHash } from 'node:crypto'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import type { Profile, ProfilePatch } from '../domain/profile'

export type ProfileOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | { outcome: 'conflict' | 'not_found' | 'stale' | 'no_change' }
export interface Profiles {
  find(principal: string): Promise<Profile | null>
  patch(i: {
    value: ProfilePatch
    version?: number
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<ProfileOutcome>
}
const REFUSALS: Record<
  'conflict' | 'not_found' | 'stale' | 'no_change',
  [404 | 409 | 412 | 422, string, string]
> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Profile not found'],
  stale: [412, 'STALE_VERSION', 'The profile changed since you read it'],
  no_change: [422, 'NO_CHANGE', 'Nothing would change'],
}
/** A customer's own name and email. The phone changes only through its own re-verification. */
export class ProfileService {
  constructor(private readonly store: Profiles) {}
  private customer(actor: Actor) {
    if (actor.kind !== 'customer') throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
  }
  async read(actor: Actor) {
    this.customer(actor)
    const p = await this.store.find(actor.principal)
    if (!p) throw new Denied(404, 'NOT_FOUND', 'Profile not found')
    return p
  }
  async patch(
    actor: Actor,
    v: ProfilePatch,
    version: number | undefined,
    ctx: { key: string; correlation: string },
  ) {
    this.customer(actor)
    const out = await this.store.patch({
      value: v,
      version,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(
          ['patch_me_profile', actor.principal, String(version ?? ''), JSON.stringify(v)].join('\n'),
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
