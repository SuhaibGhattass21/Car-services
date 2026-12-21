import { EvaluationNotFound } from '../../domain/errors/identity.errors'
import { evaluationRefusal } from '../../domain/errors/identity.errors'
import { createHash } from 'node:crypto'
import {
  evaluationListing,
  type EvaluationFilters,
  type NewEvaluation,
} from '../../domain/rules/evaluation.rules'
import { encodeCursor, type Page } from '../../../../shared/paging'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { Reach, Evaluations } from '../ports/evaluation.port'
const sha = (parts: unknown[]) => createHash('sha256').update(parts.join('\n')).digest('hex')

/** Manager evaluations. The completed-task count is measured by the server, never supplied. */
export class EvaluationService {
  constructor(
    private readonly store: Evaluations,
    private readonly auth: Authorizer,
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
  async list(actor: Actor, page: Page, filters: EvaluationFilters) {
    const r = await this.reach(actor, 'get_evaluations')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...e }) => e),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(evaluationListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_evaluations_id')
    const e = await this.store.find(id, actor.principal, r)
    if (!e) throw new EvaluationNotFound()
    return e
  }
  async create(actor: Actor, v: NewEvaluation, ctx: { key: string; id: string; correlation: string }) {
    // Any grant lets a manager try. The store insists on a direct management relationship.
    await this.reach(actor, 'post_evaluations')
    const out = await this.store.create({
      value: v,
      id: ctx.id,
      key: ctx.key,
      requestHash: sha(['post_evaluations', v.staff, v.starts, v.ends, v.comments]),
      receipt: { id: ctx.id, version: 1, state: 'recorded', correlation: ctx.correlation },
      actor: actor.principal,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw evaluationRefusal(out.outcome)
  }
}
