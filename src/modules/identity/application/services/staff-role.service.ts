import { StaffRoleNotFound } from '../../domain/errors/identity.errors'
import { staffRoleRefusal } from '../../domain/errors/identity.errors'
import { createHash } from 'node:crypto'
import { encodeCursor } from '../../../../shared/paging'
import { stateAt, type NewStaffRole } from '../../domain/rules/staff-role.rules'
import { requireScope, type Authorizer } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { StaffRoleFilter, StaffRoles } from '../ports/staff-role.port'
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
    if (!r) throw new StaffRoleNotFound()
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
    throw staffRoleRefusal(out.outcome)
  }
}
