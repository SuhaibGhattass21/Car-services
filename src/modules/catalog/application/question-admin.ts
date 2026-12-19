import { createHash } from 'node:crypto'
import { requireScope, type Authorizer } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import {
  questionListing,
  type QuestionRecord,
  type QuestionFilters,
  type NewQuestion,
} from '../domain/question'

export type QuestionOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'unknown_template'
        | 'wrong_kind'
        | 'not_draft'
        | 'duplicate_code'
        | 'duplicate_position'
        | 'bad_condition'
    }
export interface QuestionStore {
  list(p: Page & { limit: number }, f: QuestionFilters): Promise<(QuestionRecord & { mark: string })[]>
  find(id: string): Promise<QuestionRecord | null>
  create(i: {
    value: NewQuestion
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<QuestionOutcome>
}
const REFUSALS: Record<string, [409 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  unknown_template: [422, 'UNKNOWN_TEMPLATE', 'The template does not exist'],
  wrong_kind: [422, 'TEMPLATE_HAS_NO_QUESTIONS', 'Workflow templates have no questions'],
  not_draft: [422, 'TEMPLATE_NOT_DRAFT', 'Only a draft template can take new questions'],
  duplicate_code: [409, 'DUPLICATE_QUESTION', 'That code already exists in the template'],
  duplicate_position: [409, 'DUPLICATE_POSITION', 'That position is already taken in the template'],
  bad_condition: [422, 'INVALID_CONDITION', 'The condition must refer to an earlier question it fits'],
}
/** Typed fields and checklist criteria of form templates. Super Admin only. */
export class QuestionAdminService {
  constructor(
    private readonly store: QuestionStore,
    private readonly auth: Authorizer,
  ) {}
  async list(actor: Actor, page: Page, filters: QuestionFilters) {
    await requireScope(this.auth, actor, 'get_questions', 'organization')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...b }) => b),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(questionListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    await requireScope(this.auth, actor, 'get_questions_id', 'organization')
    const b = await this.store.find(id)
    if (!b) throw new Denied(404, 'NOT_FOUND', 'Question not found')
    return b
  }
  async create(actor: Actor, v: NewQuestion, ctx: { key: string; id: string; correlation: string }) {
    await requireScope(this.auth, actor, 'post_questions', 'organization')
    const out = await this.store.create({
      value: v,
      id: ctx.id,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_questions', actor.principal, JSON.stringify(v)].join('\n'))
        .digest('hex'),
      receipt: {
        id: ctx.id,
        version: 1,
        state: 'active',
        correlation: ctx.correlation,
      },
      actor: actor.principal,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
