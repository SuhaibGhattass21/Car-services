import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { createLegRefusal, transitionLegRefusal } from '../../domain/errors/custody.errors'
import type { LegTransition, NewLeg } from '../../domain/rules/leg.rules'
import type { CustodyReach } from '../ports/custody-read.port'
import type { LegCreatePort } from '../ports/leg-create.port'
import type { LegTransitionPort } from '../ports/leg-transition.port'

const sha = (...parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')

/** Operations plans movement legs; Operations and the crew move them along. */
export class LegActionsService {
  constructor(
    private readonly creates: LegCreatePort,
    private readonly moves: LegTransitionPort,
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
  async create(actor: Actor, v: NewLeg, ctx: { key: string; correlation: string }) {
    const reach = await this.reach(actor, 'post_legs')
    const out = await this.creates.create({
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: sha('post_legs', actor.principal, JSON.stringify(v)),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw createLegRefusal(out.outcome)
  }
  async transition(
    actor: Actor,
    leg: string,
    version: number,
    v: LegTransition,
    ctx: { key: string; correlation: string },
  ) {
    const reach = await this.reach(actor, 'post_legs_id_transition')
    const out = await this.moves.transition({
      leg,
      version,
      value: v,
      principal: actor.principal,
      reach,
      key: ctx.key,
      requestHash: sha(
        'post_legs_id_transition',
        actor.principal,
        leg,
        String(version),
        JSON.stringify(v),
      ),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw transitionLegRefusal(out.outcome)
  }
}
