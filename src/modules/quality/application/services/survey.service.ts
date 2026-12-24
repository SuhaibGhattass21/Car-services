import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { RESPOND_SURVEY_REFUSALS, SurveyNotFound, refusalOf } from '../../domain/errors/quality.errors'
import { surveyListing, type SurveyFilters, type SurveyResponse } from '../../domain/rules/survey.rules'
import type { Reach } from '../ports/qc.port'
import type { SurveyPort } from '../ports/survey.port'

/** Customer Service reads feedback; the job's owner answers an invitation once, if they choose to. */
export class SurveyService {
  constructor(
    private readonly store: SurveyPort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<Reach> {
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
  async list(actor: Actor, page: Page, filters: SurveyFilters) {
    const r = await this.reach(actor, 'get_surveys')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...x }) => x),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(surveyListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_surveys_id')
    const x = await this.store.find(id, actor.principal, r)
    if (!x) throw new SurveyNotFound()
    return x
  }
  async respond(actor: Actor, id: string, v: SurveyResponse, ctx: { key: string; correlation: string }) {
    if (actor.kind !== 'customer') throw new RoleDenied()
    const out = await this.store.respond({
      id,
      value: v,
      principal: actor.principal,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_surveys_id_respond', actor.principal, id, JSON.stringify(v)].join('\n'))
        .digest('hex'),
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay')
      return (out as unknown as { receipt: { version: number } }).receipt
    throw refusalOf(RESPOND_SURVEY_REFUSALS, out.outcome)
  }
}
