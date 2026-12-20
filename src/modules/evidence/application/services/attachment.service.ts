import { AttachmentNotFound } from '../../domain/errors/evidence.errors'
import { attachmentRefusal } from '../../domain/errors/evidence.errors'
import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { RoleDenied } from '../../../../shared/errors'
import { encodeCursor, type Page } from '../../../../shared/paging'
import {
  attachmentListing,
  type AttachmentFilters,
  type NewAttachment,
} from '../../domain/rules/attachment.rules'
import { AttachmentReach, AttachmentPort } from '../ports/attachment.port'
/** Links an uploaded file to a record, with a visibility that is checked on every read. */
export class AttachmentService {
  constructor(
    private readonly store: AttachmentPort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<AttachmentReach> {
    if (actor.kind === 'customer')
      return { customer: true, all: false, department: false, assigned: false }
    const scopes: Scope[] = await this.auth.scopes(actor.principal, operation)
    const r = {
      customer: false,
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      assigned: scopes.includes('own') || scopes.includes('assigned'),
    }
    if (!r.all && !r.department && !r.assigned) throw new RoleDenied()
    return r
  }
  async list(actor: Actor, page: Page, filters: AttachmentFilters) {
    const r = await this.reach(actor, 'get_attachments')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...a }) => a),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(attachmentListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_attachments_id')
    const a = await this.store.find(id, actor.principal, r)
    if (!a) throw new AttachmentNotFound()
    return a
  }
  async create(actor: Actor, v: NewAttachment, ctx: { key: string; id: string; correlation: string }) {
    const reach = await this.reach(actor, 'post_attachments')
    const out = await this.store.create({
      value: v,
      id: ctx.id,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_attachments', actor.principal, JSON.stringify(v)].join('\n'))
        .digest('hex'),
      receipt: { id: ctx.id, version: 1, state: 'attached', correlation: ctx.correlation },
      actor: actor.principal,
      reach,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw attachmentRefusal(out.outcome)
  }
}
