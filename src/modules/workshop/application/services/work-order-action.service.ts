import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import {
  ASSIGN_WORK_REFUSALS,
  FEEDBACK_WORK_REFUSALS,
  TRANSITION_WORK_REFUSALS,
  refusalOf,
} from '../../domain/errors/workshop.errors'
import {
  BROAD_EVENTS,
  type NewFeedback,
  type WorkAssignment,
  type WorkTransition,
} from '../../domain/rules/work-order-action.rules'
import type { WorkshopReach } from '../ports/diagnosis-read.port'
import type { WorkActionDone, WorkOrderActionPort } from '../ports/work-order-action.port'

const sha = (...parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
type Ctx = { key: string; correlation: string }

/** Operations assigns work, the workshop and technical side move it along and report on it. */
export class WorkOrderActionService {
  constructor(
    private readonly store: WorkOrderActionPort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string) {
    if (actor.kind === 'customer') throw new RoleDenied()
    const scopes: Scope[] = await this.auth.scopes(actor.principal, operation)
    const r: WorkshopReach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    return r
  }
  private common(
    actor: Actor,
    reach: WorkshopReach,
    id: string,
    version: number,
    ctx: Ctx,
    hash: string,
  ) {
    return {
      principal: actor.principal,
      reach,
      id,
      version,
      key: ctx.key,
      requestHash: hash,
      correlation: ctx.correlation,
    }
  }
  private done(out: WorkActionDone | { outcome: string }, table: Parameters<typeof refusalOf>[0]) {
    if (out.outcome === 'done' || out.outcome === 'replay') return (out as WorkActionDone).receipt
    throw refusalOf(table, out.outcome)
  }
  async assign(actor: Actor, id: string, version: number, v: WorkAssignment, ctx: Ctx) {
    const reach = await this.reach(actor, 'post_work_orders_id_assign')
    const hash = sha('assign', actor.principal, id, String(version), JSON.stringify(v))
    return this.done(
      await this.store.assign({ ...this.common(actor, reach, id, version, ctx, hash), value: v }),
      ASSIGN_WORK_REFUSALS,
    )
  }
  async feedback(actor: Actor, id: string, version: number, v: NewFeedback, ctx: Ctx) {
    const reach = await this.reach(actor, 'post_work_orders_id_feedback')
    const hash = sha('feedback', actor.principal, id, String(version), JSON.stringify(v))
    return this.done(
      await this.store.feedback({ ...this.common(actor, reach, id, version, ctx, hash), value: v }),
      FEEDBACK_WORK_REFUSALS,
    )
  }
  async transition(actor: Actor, id: string, version: number, v: WorkTransition, ctx: Ctx) {
    const reach = await this.reach(actor, 'post_work_orders_id_transition')
    const broad = reach.all || reach.department
    if (BROAD_EVENTS.includes(v.event) && !broad)
      throw refusalOf(TRANSITION_WORK_REFUSALS, 'event_not_allowed')
    const hash = sha('transition', actor.principal, id, String(version), JSON.stringify(v))
    return this.done(
      await this.store.transition({
        ...this.common(actor, reach, id, version, ctx, hash),
        value: v,
        broad,
      }),
      TRANSITION_WORK_REFUSALS,
    )
  }
}
