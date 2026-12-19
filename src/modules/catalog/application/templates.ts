import { createHash } from 'node:crypto'
import { requireScope, type Authorizer, type Scope } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import {
  fieldListing,
  templateListing,
  type NewTemplate,
  type TemplateFilters,
  type TemplateRecord,
} from '../domain/template'

export type FieldRecord = {
  id: string
  code: string
  position: number
  label_en: string
  label_ar: string
  kind: string
  options?: string[]
  condition?: Record<string, unknown>
  required: boolean
  critical: boolean
}
/** Which templates an employee may read the fields of. */
export type FieldReach = { all: boolean; department: boolean; assigned: boolean }
export type TemplateOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'not_found'
        | 'stale'
        | 'invalid_state'
        | 'duplicate'
        | 'bad_condition_form'
        | 'bad_department'
    }
  | { outcome: 'invalid'; problems: string[] }
  | { outcome: 'in_use'; users: string[] }
export interface Templates {
  list(p: Page & { limit: number }, f: TemplateFilters): Promise<(TemplateRecord & { mark: string })[]>
  find(id: string): Promise<TemplateRecord | null>
  fields(
    id: string,
    p: Page & { limit: number },
    self: string,
    r: FieldReach,
  ): Promise<(FieldRecord & { mark: string })[] | null>
  create(i: {
    value: NewTemplate
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<TemplateOutcome>
  change(i: {
    action: 'publish' | 'retire'
    id: string
    version: number
    reason: string | null
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<TemplateOutcome>
}
const REFUSALS: Record<string, [404 | 409 | 412 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Template not found'],
  stale: [412, 'STALE_VERSION', 'The template changed since you read it'],
  invalid_state: [409, 'INVALID_STATE', 'The template is not in a state that allows this'],
  duplicate: [409, 'DUPLICATE_TEMPLATE', 'That kind, code and revision already exists'],
  bad_condition_form: [
    422,
    'INVALID_CONDITION_FORM',
    'The condition form must be a condition template that is not retired',
  ],
  bad_department: [
    422,
    'INVALID_DEPARTMENT',
    'A step names a department that does not exist or is inactive',
  ],
}
/** Workflow and form revisions. Super Admin manages them, employees read the fields of work they hold. */
export class TemplateService {
  constructor(
    private readonly store: Templates,
    private readonly auth: Authorizer,
  ) {}
  private done(out: TemplateOutcome) {
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    if (out.outcome === 'invalid')
      throw new Denied(422, 'TEMPLATE_INVALID', 'Cannot publish: ' + out.problems.join(', '))
    if (out.outcome === 'in_use')
      throw new Denied(409, 'TEMPLATE_IN_USE', 'Still used by: ' + out.users.join(', '))
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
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
    if (!t) throw new Denied(404, 'NOT_FOUND', 'Template not found')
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
    if (!r.all && !r.department && !r.assigned)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    // Out of reach looks the same as missing.
    const rows = await this.store.fields(id, { ...page, limit: page.limit + 1 }, actor.principal, r)
    if (!rows) throw new Denied(404, 'NOT_FOUND', 'Template not found')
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
