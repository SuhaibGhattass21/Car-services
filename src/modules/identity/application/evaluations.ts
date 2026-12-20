import { createHash } from 'node:crypto'
import {
  evaluationListing,
  type Evaluation,
  type EvaluationFilters,
  type NewEvaluation,
} from '../domain/evaluation'
import { encodeCursor, type Page } from '../../../shared/paging'
import type { Authorizer, Scope } from '../../../shared/authorizer'
import type { Receipt } from '../../../shared/receipt'
import type { Actor } from '../../../shared/actor'
import { Denied } from '../../../shared/errors'

/** Which evaluations a caller may read: all, their department's, their direct reports', or their own. */
export type Reach = { all: boolean; department: boolean; reports: boolean; own: boolean }
export type EvaluationOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | { outcome: 'conflict' | 'not_your_report' | 'period_open' | 'overlap' }
export interface Evaluations {
  list(
    p: Page & { limit: number },
    f: EvaluationFilters,
    self: string,
    r: Reach,
  ): Promise<(Evaluation & { mark: string })[]>
  find(id: string, self: string, r: Reach): Promise<Evaluation | null>
  create(i: {
    value: NewEvaluation
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<EvaluationOutcome>
}
const REFUSALS: Record<string, [409 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_your_report: [422, 'NOT_YOUR_REPORT', 'You can only evaluate staff you manage directly'],
  period_open: [422, 'PERIOD_NOT_ENDED', 'The evaluation period must end before today'],
  overlap: [409, 'OVERLAPPING_EVALUATION', 'This person already has an evaluation in that period'],
}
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
    if (!r.all && !r.department && !r.reports && !r.own)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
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
    if (!e) throw new Denied(404, 'NOT_FOUND', 'Evaluation not found')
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
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
