import { createHash } from 'node:crypto'
import type { Authorizer } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { trackAuthorityRefusal } from '../../domain/errors/custody.errors'
import type { NewTrackAuthority } from '../../domain/rules/track-source.rules'
import type { TrackAuthorityPort } from '../ports/track-authority.port'

/** Operations records who approved tracking a vehicle or a fleet unit, with which device and why. */
export class TrackAuthorityService {
  constructor(
    private readonly store: TrackAuthorityPort,
    private readonly auth: Authorizer,
  ) {}
  async authorize(
    actor: Actor,
    target: string,
    v: NewTrackAuthority,
    ctx: { key: string; correlation: string },
  ) {
    const scopes =
      actor.kind === 'customer'
        ? []
        : await this.auth.scopes(actor.principal, 'post_track_sources_id_authorize')
    if (scopes.length === 0) throw new RoleDenied()
    const out = await this.store.authorize({
      target,
      value: v,
      principal: actor.principal,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(
          ['post_track_sources_id_authorize', actor.principal, target, JSON.stringify(v)].join('\n'),
        )
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw trackAuthorityRefusal(out.outcome)
  }
}
