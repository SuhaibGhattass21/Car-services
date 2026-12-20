import { TemplateNotFound } from '../../domain/errors/catalog.errors'
import { templateRefusal } from '../../domain/errors/catalog.errors'
import { createHash } from 'node:crypto'
import { requireScope, type Authorizer, type Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { DomainError, RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  fieldListing,
  templateListing,
  type NewTemplate,
  type TemplateFilters,
} from '../../domain/rules/template.rules'
import { FieldReach, TemplateOutcome, TemplatePort } from '../ports/template.port'
/** Workflow and form revisions. Super Admin manages them, employees read the fields of work they hold. */
export class TemplateService {
  constructor(
    private readonly store: TemplatePort,
    private readonly auth: Authorizer,
  ) {}
  private done(out: TemplateOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    if (out.outcome === 'invalid')
      throw new DomainError('invalid', 'TEMPLATE_INVALID', 'Cannot publish: ' + out.problems.join(', '))
    if (out.outcome === 'in_use')
      throw new DomainError('conflict', 'TEMPLATE_IN_USE', 'Still used by: ' + out.users.join(', '))
    throw templateRefusal(out.outcome)
  }
  async list(actor: Actor, page: Page, filters: TemplateFilters) {
    await requireScope(this.auth, actor, 'get_templates', 'organization')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...t }) => t),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(templateListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    await requireScope(this.auth, actor, 'get_templates_id', 'organization')
    const t = await this.store.find(id)
    if (!t) throw new TemplateNotFound()
    return t
  }
  async fields(actor: Actor, id: string, page: Page) {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, 'get_templates_id_fields')
    const r: FieldReach = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      // Whoever holds only own scope is treated as assigned: reach comes from tasks they own.
      assigned: scopes.some((s) => s === 'assigned' || s === 'related' || s === 'own'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    // Out of reach looks the same as missing.
    const rows = await this.store.fields(id, { ...page, limit: page.limit + 1 }, actor.principal, r)
    if (!rows) throw new TemplateNotFound()
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...f }) => f),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(fieldListing(id), page, last.mark, last.id)
          : undefined,
    }
  }
  async create(actor: Actor, v: NewTemplate, ctx: { key: string; id: string; correlation: string }) {
    await requireScope(this.auth, actor, 'post_templates', 'organization')
    return this.done(
      await this.store.create({
        value: v,
        id: ctx.id,
        key: ctx.key,
        requestHash: createHash('sha256')
          .update(['post_templates', actor.principal, JSON.stringify(v)].join('\n'))
          .digest('hex'),
        receipt: { id: ctx.id, version: 1, state: 'draft', correlation: ctx.correlation },
        actor: actor.principal,
        correlation: ctx.correlation,
      }),
    )
  }
  async change(
    actor: Actor,
    action: 'publish' | 'retire',
    id: string,
    version: number,
    reason: string | null,
    ctx: { key: string; correlation: string },
  ) {
    const operation = action === 'publish' ? 'post_templates_id_publish' : 'post_templates_id_retire'
    await requireScope(this.auth, actor, operation, 'organization')
    return this.done(
      await this.store.change({
        action,
        id,
        version,
        reason,
        key: ctx.key,
        requestHash: createHash('sha256')
          .update([operation, actor.principal, id, String(version), reason ?? ''].join('\n'))
          .digest('hex'),
        actor: actor.principal,
        correlation: ctx.correlation,
      }),
    )
  }
}
