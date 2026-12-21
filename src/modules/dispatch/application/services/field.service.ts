import type { Authorizer } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { DispatchNotFound } from '../../domain/errors/dispatch.errors'
import { fieldListing, fieldWorkListing } from '../../domain/rules/field.rules'
import type { FieldPort } from '../ports/field.port'

/** What a crew member sees of their own assignments, and nothing commercial. */
export class FieldService {
  constructor(
    private readonly store: FieldPort,
    private readonly auth: Authorizer,
  ) {}
  private async allowed(actor: Actor, operation: string) {
    const scopes = actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    if (scopes.length === 0) throw new RoleDenied()
  }
  async list(actor: Actor, page: Page) {
    await this.allowed(actor, 'get_field_assignments')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, actor.principal)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...a }) => a),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(fieldListing, page, last.mark, last.id)
          : undefined,
    }
  }
  async brief(actor: Actor, id: string) {
    await this.allowed(actor, 'get_field_assignments_id_brief')
    const b = await this.store.brief(id, actor.principal)
    if (!b) throw new DispatchNotFound()
    return b
  }
  async work(actor: Actor, id: string, page: Page) {
    await this.allowed(actor, 'get_field_assignments_id_work')
    const rows = await this.store.work(id, { ...page, limit: page.limit + 1 }, actor.principal)
    if (!rows) throw new DispatchNotFound()
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...w }) => w),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(fieldWorkListing(id), page, last.mark, last.id)
          : undefined,
    }
  }
}
