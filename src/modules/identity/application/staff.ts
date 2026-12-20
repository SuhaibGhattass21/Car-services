import { createHash } from 'node:crypto'
import { encodeCursor, type Page } from '../../../shared/paging'
import { staffListing, type NewStaff, type Staff, type StaffFilters } from '../domain/staff'
import type { Authorizer, Scope } from '../../../shared/authorizer'
import type { Receipt } from '../../../shared/receipt'
import type { Actor } from '../../../shared/actor'
import { Denied } from '../../../shared/errors'

/** Which staff rows a caller may see: everyone, their own department, or only themselves. */
export type Visible = { all: boolean; department: boolean; own: boolean }
export type StaffOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'duplicate'
        | 'unknown_actor'
        | 'kind_mismatch'
        | 'identity_disabled'
        | 'unknown_department'
        | 'unknown_manager'
        | 'not_found'
        | 'stale'
        | 'invalid_state'
        | 'self_suspend'
    }
export interface StaffDirectory {
  list(
    p: Page & { limit: number },
    f: StaffFilters,
    self: string,
    v: Visible,
  ): Promise<(Staff & { mark: string })[]>
  find(id: string, self: string, v: Visible): Promise<Staff | null>
  create(i: {
    value: NewStaff
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<StaffOutcome>
  suspend(i: {
    id: string
    version: number
    reason: string
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<StaffOutcome>
}
const REFUSALS: Record<string, [404 | 409 | 412 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  duplicate: [409, 'DUPLICATE_STAFF', 'That identity or employee number already has a staff record'],
  unknown_actor: [422, 'UNKNOWN_IDENTITY', 'The identity does not exist or is not a staff identity'],
  kind_mismatch: [422, 'EMPLOYMENT_MISMATCH', 'The identity kind does not match the employment type'],
  identity_disabled: [
    422,
    'IDENTITY_DISABLED',
    'The identity is disabled, so the record cannot be active',
  ],
  unknown_department: [422, 'UNKNOWN_DEPARTMENT', 'The department does not exist or is inactive'],
  unknown_manager: [422, 'UNKNOWN_MANAGER', 'The manager does not exist or is inactive'],
  not_found: [404, 'NOT_FOUND', 'Staff record not found'],
  stale: [412, 'STALE_VERSION', 'The staff record changed. Reload it and try again'],
  invalid_state: [409, 'INVALID_STATE', 'The staff record is already inactive'],
  self_suspend: [422, 'SELF_SUSPEND', 'You cannot suspend yourself'],
}
const sha = (parts: unknown[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
const refuse = (o: StaffOutcome): never => {
  const [status, code, message] = REFUSALS[o.outcome]
  throw new Denied(status, code, message)
}

/** Personnel records. Reads follow the grant's scope; writes need organization scope. */
export class StaffService {
  constructor(
    private readonly store: StaffDirectory,
    private readonly auth: Authorizer,
  ) {}
  private async visible(actor: Actor, operation: string): Promise<Visible> {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    const v = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      own: scopes.includes('own'),
    }
    if (!v.all && !v.department && !v.own)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
    return v
  }
  private async organization(actor: Actor, operation: string) {
    const v = await this.visible(actor, operation)
    if (!v.all) throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
  }
  async list(actor: Actor, page: Page, filters: StaffFilters) {
    const v = await this.visible(actor, 'get_staff')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, v)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...s }) => s),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(staffListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const v = await this.visible(actor, 'get_staff_id')
    // Out of scope looks the same as missing, so ids cannot be probed.
    const s = await this.store.find(id, actor.principal, v)
    if (!s) throw new Denied(404, 'NOT_FOUND', 'Staff record not found')
    return s
  }
  async create(actor: Actor, value: NewStaff, ctx: { key: string; id: string; correlation: string }) {
    await this.organization(actor, 'post_staff')
    const out = await this.store.create({
      value,
      id: ctx.id,
      key: ctx.key,
      requestHash: sha([
        'post_staff',
        value.actor,
        value.employee_no,
        value.full_name,
        value.phone,
        value.contact ?? '',
        value.department,
        value.manager ?? '',
        value.job_title,
        value.employment,
        value.start_date,
        value.end_date ?? '',
        value.active,
      ]),
      receipt: {
        id: ctx.id,
        version: 1,
        state: value.active ? 'active' : 'inactive',
        correlation: ctx.correlation,
      },
      actor: actor.principal,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    return refuse(out)
  }
  async suspend(
    actor: Actor,
    id: string,
    version: number,
    value: { reason: string },
    ctx: { key: string; correlation: string },
  ) {
    await this.organization(actor, 'post_staff_id_suspend')
    const out = await this.store.suspend({
      id,
      version,
      reason: value.reason,
      key: ctx.key,
      requestHash: sha(['post_staff_id_suspend', id, version, value.reason]),
      actor: actor.principal,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    return refuse(out)
  }
}
