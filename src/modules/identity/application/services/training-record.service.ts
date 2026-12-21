import { TrainingRecordNotFound } from '../../domain/errors/identity.errors'
import { trainingRecordRefusal } from '../../domain/errors/identity.errors'
import { createHash } from 'node:crypto'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  trainingListing,
  type NewTraining,
  type TrainingFilters,
} from '../../domain/rules/training.rules'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { DomainError, RoleDenied } from '../../../../shared/errors'
import { Reach, TrainingOutcome, Trainings } from '../ports/training-record.port'
const sha = (parts: unknown[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
const finish = (o: TrainingOutcome) => {
  if (o.outcome === 'done' || o.outcome === 'replay') return o.receipt
  throw trainingRecordRefusal(o.outcome)
}

/** Training, certificates and qualifications. HR manages, employees record their own completion. */
export class TrainingRecordService {
  constructor(
    private readonly store: Trainings,
    private readonly auth: Authorizer,
    private readonly now: () => number = Date.now,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<Reach> {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      reports: scopes.includes('related') || scopes.includes('assigned'),
      own: scopes.includes('own'),
    }
    if (!r.all && !r.department && !r.reports && !r.own) throw new RoleDenied()
    return r
  }
  /** Managing records is for HR and managers. An own-scope grant alone does not allow it. */
  private async manager(actor: Actor, operation: string): Promise<Reach> {
    const r = await this.reach(actor, operation)
    if (!r.all && !r.department && !r.reports) throw new RoleDenied()
    return { ...r, own: false }
  }
  async list(actor: Actor, page: Page, filters: TrainingFilters) {
    const r = await this.reach(actor, 'get_trainings')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...t }) => t),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(trainingListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_trainings_id')
    const t = await this.store.find(id, actor.principal, r)
    if (!t) throw new TrainingRecordNotFound()
    return t
  }
  private noFuture(at: string | undefined) {
    // A completion cannot be in the future.
    if (at && Date.parse(at) > this.now() + 60000)
      throw new DomainError('invalid', 'FUTURE_TIME', 'Completion cannot be in the future')
  }
  async create(actor: Actor, v: NewTraining, ctx: { key: string; id: string; correlation: string }) {
    const reach = await this.manager(actor, 'post_trainings')
    this.noFuture(v.completed)
    return finish(
      await this.store.create({
        value: v,
        id: ctx.id,
        key: ctx.key,
        requestHash: sha([
          'post_trainings',
          v.staff,
          v.category,
          v.skill,
          v.trainer ?? '',
          v.completed ?? '',
          v.expires ?? '',
          v.proof ?? '',
        ]),
        receipt: {
          id: ctx.id,
          version: 1,
          state: v.completed ? 'completed' : 'assigned',
          correlation: ctx.correlation,
        },
        reach,
        actor: actor.principal,
        correlation: ctx.correlation,
      }),
    )
  }
  private write(
    actor: Actor,
    id: string,
    version: number,
    ctx: { key: string; correlation: string },
    op: string,
    parts: unknown[],
  ) {
    return {
      id,
      version,
      key: ctx.key,
      requestHash: sha([op, id, version, ...parts]),
      actor: actor.principal,
      correlation: ctx.correlation,
    }
  }
  async complete(
    actor: Actor,
    id: string,
    version: number,
    v: { completed: string; proof?: string },
    ctx: { key: string; correlation: string },
  ) {
    const r = await this.reach(actor, 'post_trainings_id_complete')
    if (!r.own) throw new RoleDenied()
    this.noFuture(v.completed)
    return finish(
      await this.store.complete({
        ...this.write(actor, id, version, ctx, 'post_trainings_id_complete', [
          v.completed,
          v.proof ?? '',
        ]),
        ...v,
      }),
    )
  }
  async verify(actor: Actor, id: string, version: number, ctx: { key: string; correlation: string }) {
    const reach = await this.manager(actor, 'post_trainings_id_verify')
    return finish(
      await this.store.verify({
        ...this.write(actor, id, version, ctx, 'post_trainings_id_verify', []),
        reach,
      }),
    )
  }
}
