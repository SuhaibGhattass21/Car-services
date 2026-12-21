import { InteractionNotFound } from '../../domain/errors/customers.errors'
import { interactionRefusal } from '../../domain/errors/customers.errors'
import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  interactionListing,
  type InteractionFilters,
  type NewInteraction,
} from '../../domain/rules/interaction.rules'
import { InteractionReach, InteractionOutcome, InteractionPort } from '../ports/interaction.port'
const hash = (parts: string[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
/** The CRM log of calls, app chats and WhatsApp summaries, with follow-ups for Customer Service. */
export class InteractionService {
  constructor(
    private readonly store: InteractionPort,
    private readonly auth: Authorizer,
  ) {}
  private async staff(actor: Actor, operation: string): Promise<InteractionReach> {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    return r
  }
  private done(out: InteractionOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw interactionRefusal(out.outcome)
  }
  async list(actor: Actor, page: Page, filters: InteractionFilters) {
    const r = await this.staff(actor, 'get_interactions')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...i }) => i),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(interactionListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.staff(actor, 'get_interactions_id')
    const i = await this.store.find(id, actor.principal, r)
    if (!i) throw new InteractionNotFound()
    return i
  }
  async create(actor: Actor, v: NewInteraction, ctx: { key: string; id: string; correlation: string }) {
    const reach = await this.staff(actor, 'post_interactions')
    return this.done(
      await this.store.create({
        value: v,
        id: ctx.id,
        key: ctx.key,
        requestHash: hash(['post_interactions', actor.principal, JSON.stringify(v)]),
        actor: actor.principal,
        reach,
        correlation: ctx.correlation,
      }),
    )
  }
  async complete(
    actor: Actor,
    id: string,
    outcome: string,
    version: number,
    ctx: { key: string; correlation: string },
  ) {
    const reach = await this.staff(actor, 'post_interactions_id_complete')
    return this.done(
      await this.store.complete({
        id,
        outcome,
        version,
        key: ctx.key,
        requestHash: hash([
          'post_interactions_id_complete',
          actor.principal,
          id,
          String(version),
          outcome,
        ]),
        actor: actor.principal,
        reach,
        correlation: ctx.correlation,
      }),
    )
  }
}
