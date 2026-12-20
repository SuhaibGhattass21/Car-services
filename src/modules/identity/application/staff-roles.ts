import { createHash } from 'node:crypto'
import { encodeCursor, type Page } from '../../../shared/paging'
import { stateAt, type NewStaffRole, type StaffRole } from '../domain/staff-role'
import { requireScope, type Authorizer } from '../../../shared/authorizer'
import type { Receipt } from '../../../shared/receipt'
import type { Actor } from '../../../shared/actor'
import { Denied } from '../../../shared/errors'

export type StaffRoleOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'unknown_staff'
        | 'staff_not_eligible'
        | 'unknown_role'
        | 'inactive_role'
        | 'department_mismatch'
        | 'self_assignment'
        | 'overlap'
    }
export type StaffRoleFilter = Page & { staff?: string; role?: string }
export interface StaffRoles {
  list(p: StaffRoleFilter): Promise<(StaffRole & { mark: string })[]>
  find(id: string): Promise<StaffRole | null>
  create(i: {
    value: NewStaffRole
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<StaffRoleOutcome>
}
const REFUSALS: Record<string, [422 | 409, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  unknown_staff: [422, 'UNKNOWN_STAFF', 'The staff member does not exist'],
  staff_not_eligible: [422, 'STAFF_NOT_ELIGIBLE', 'The staff member is not active'],
  unknown_role: [422, 'UNKNOWN_ROLE', 'The role does not exist'],
  inactive_role: [422, 'INACTIVE_ROLE', 'The role is not active'],
  department_mismatch: [422, 'DEPARTMENT_MISMATCH', 'The role belongs to another department'],
  self_assignment: [422, 'SELF_ASSIGNMENT', 'You cannot assign a role to yourself'],
  overlap: [409, 'OVERLAPPING_ASSIGNMENT', 'The staff member already holds this role in that period'],
}
/** Staff role administration. Every operation needs an active grant with organization scope. */
export class StaffRoleService {
  constructor(
    private readonly store: StaffRoles,
    private readonly auth: Authorizer,
  ) {}
  async list(actor: Actor, page: StaffRoleFilter) {
    await requireScope(this.auth, actor, 'get_staff_roles', 'organization')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 })
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...r }) => r),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(`staff-roles|${page.staff ?? ''}|${page.role ?? ''}`, page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    await requireScope(this.auth, actor, 'get_staff_roles_id', 'organization')
    const r = await this.store.find(id)
    if (!r) throw new Denied(404, 'NOT_FOUND', 'Staff role not found')
    return r
  }
  async create(
    actor: Actor,
    value: NewStaffRole,
    ctx: { key: string; id: string; correlation: string },
  ) {
    await requireScope(this.auth, actor, 'post_staff_roles', 'organization')
    const out = await this.store.create({
      value,
      id: ctx.id,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_staff_roles', value.staff, value.role, value.starts, value.ends ?? ''].join('\n'))
        .digest('hex'),
      receipt: { id: ctx.id, version: 1, state: stateAt(value), correlation: ctx.correlation },
      actor: actor.principal,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
