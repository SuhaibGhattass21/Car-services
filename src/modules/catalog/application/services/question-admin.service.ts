import { QuestionNotFound } from '../../domain/errors/catalog.errors'
import { questionRefusal } from '../../domain/errors/catalog.errors'
import { createHash } from 'node:crypto'
import { requireScope, type Authorizer } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  questionListing,
  type QuestionFilters,
  type NewQuestion,
} from '../../domain/rules/question.rules'
import { QuestionPort } from '../ports/question.port'
/** Typed fields and checklist criteria of form templates. Super Admin only. */
export class QuestionAdminService {
  constructor(
    private readonly store: QuestionPort,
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
    if (!b) throw new QuestionNotFound()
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
    throw questionRefusal(out.outcome)
  }
}
