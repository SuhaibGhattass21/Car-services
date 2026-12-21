import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import {
  createTrackingRefusal,
  endTrackingRefusal,
  positionsRefusal,
} from '../../domain/errors/custody.errors'
import type { EndTracking, NewTracking, Point } from '../../domain/rules/tracking.rules'
import type { CustodyReach } from '../ports/custody-read.port'
import type { TrackingWritePort } from '../ports/tracking-write.port'

const sha = (...parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
type Ctx = { key: string; correlation: string }

/** Operations and Fleet bind and release position sources; the bound device reports its readings. */
export class TrackingActionsService {
  constructor(
    private readonly store: TrackingWritePort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<CustodyReach> {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    return r
  }
  async create(actor: Actor, v: NewTracking, ctx: Ctx) {
    const reach = await this.reach(actor, 'post_tracking')
    const out = await this.store.create({
      value: v,
      reach,
      principal: actor.principal,
      key: ctx.key,
      requestHash: sha('post_tracking', actor.principal, JSON.stringify(v)),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw createTrackingRefusal(out.outcome)
  }
  async end(actor: Actor, id: string, version: number, v: EndTracking, ctx: Ctx) {
    const reach = await this.reach(actor, 'post_tracking_id_end')
    const out = await this.store.end({
      id,
      version,
      value: v,
      reach,
      principal: actor.principal,
      key: ctx.key,
      requestHash: sha('post_tracking_id_end', actor.principal, id, String(version), JSON.stringify(v)),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw endTrackingRefusal(out.outcome)
  }
  async positions(actor: Actor, id: string, points: Point[], ctx: Ctx) {
    await this.reach(actor, 'post_tracking_id_positions')
    const out = await this.store.ingest({
      id,
      session: actor.session,
      points,
      principal: actor.principal,
      key: ctx.key,
      requestHash: sha('post_tracking_id_positions', actor.principal, id, JSON.stringify(points)),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw positionsRefusal(out.outcome)
  }
}
