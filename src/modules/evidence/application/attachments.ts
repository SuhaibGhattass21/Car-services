import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import {
  attachmentListing,
  type Attachment,
  type AttachmentFilters,
  type NewAttachment,
} from '../domain/attachment'

/** A customer reaches files on their own requests. Staff reach them through organization scope or the tasks they hold or their department holds. */
export type AttachmentReach = {
  customer: boolean
  all: boolean
  department: boolean
  assigned: boolean
}
export type AttachmentOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | { outcome: 'conflict' | 'not_found' | 'bad_asset' | 'duplicate' }
export interface Attachments {
  list(
    p: Page & { limit: number },
    f: AttachmentFilters,
    self: string,
    r: AttachmentReach,
  ): Promise<(Attachment & { mark: string })[]>
  find(id: string, self: string, r: AttachmentReach): Promise<Attachment | null>
  create(i: {
    value: NewAttachment
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    reach: AttachmentReach
    correlation: string
  }): Promise<AttachmentOutcome>
}
const REFUSALS: Record<string, [404 | 409 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Not found'],
  bad_asset: [422, 'INVALID_ASSET', 'The file must be clean and uploaded by you'],
  duplicate: [409, 'DUPLICATE_ATTACHMENT', 'This file is already attached for that purpose'],
}
/** Links an uploaded file to a record, with a visibility that is checked on every read. */
export class AttachmentService {
  constructor(
    private readonly store: Attachments,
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
    if (!r.all && !r.department && !r.assigned)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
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
    if (!a) throw new Denied(404, 'NOT_FOUND', 'Attachment not found')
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
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
