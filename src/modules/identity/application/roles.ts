import { createHash } from 'node:crypto'
import type { NewRole, Permissions, Role } from '../domain/role'
import { encodeCursor, type Page } from '../domain/paging'
import { requireScope, type Authorizer } from './authorize'
import type { Actor } from './session'
import { Denied } from './staff-login'

export type Receipt = {
  id: string
  version: number
  state: string
  correlation: string
  related?: string[]
}
export type Outcome<T = Receipt> =
  | { outcome: 'done' | 'replay'; receipt: T }
  | {
      outcome: 'conflict' | 'duplicate' | 'stale' | 'not_found' | 'unknown_department' | 'foreign_grant'
    }
export interface Roles {
  list(p: Page & { department?: string }): Promise<(Role & { mark: string })[]>
  find(id: string): Promise<Role | null>
  create(i: {
    value: NewRole
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<Outcome>
  replaceGrants(i: {
    role: string
    version: number
    grants: string[]
    reason: string
    key: string
    requestHash: string
    actor: string
    correlation: string
  }): Promise<Outcome>
}
const sha = (parts: unknown[]) => createHash('sha256').update(parts.join('\n')).digest('hex')
const refused = (o: Outcome): never => {
  switch (o.outcome) {
    case 'conflict':
      throw new Denied(
        409,
        'IDEMPOTENCY_CONFLICT',
        'This request key was already used with different content',
      )
    case 'duplicate':
      throw new Denied(409, 'DUPLICATE_CODE', 'A role with this code already exists')
    case 'stale':
      throw new Denied(412, 'STALE_VERSION', 'The role changed. Reload it and try again')
    case 'not_found':
      throw new Denied(404, 'NOT_FOUND', 'Role not found')
    case 'unknown_department':
      throw new Denied(422, 'UNKNOWN_DEPARTMENT', 'The department does not exist')
    default:
      throw new Denied(422, 'GRANT_NOT_IN_ROLE', 'Every grant must belong to this role')
  }
}
/** Role administration. Each operation needs an active grant with organization scope. */
export class RoleService {
  constructor(
    private readonly store: Roles,
    private readonly auth: Authorizer,
  ) {}
  async list(actor: Actor, page: Page & { department?: string }) {
    await requireScope(this.auth, actor, 'get_roles', 'organization')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 })
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...r }) => r),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor('roles|' + (page.department ?? ''), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    await requireScope(this.auth, actor, 'get_roles_id', 'organization')
    const r = await this.store.find(id)
    if (!r) throw new Denied(404, 'NOT_FOUND', 'Role not found')
    return r
  }
  async create(actor: Actor, value: NewRole, ctx: { key: string; id: string; correlation: string }) {
    await requireScope(this.auth, actor, 'post_roles', 'organization')
    const out = await this.store.create({
      value,
      id: ctx.id,
      key: ctx.key,
      requestHash: sha(['post_roles', value.code, value.department ?? '', value.label, value.active]),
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
    return refused(out)
  }
  /** Makes exactly the listed grant rules of this role active and every other rule of the role inactive. */
  async replaceGrants(
    actor: Actor,
    role: string,
    version: number,
    value: Permissions,
    ctx: { key: string; correlation: string },
  ) {
    await requireScope(this.auth, actor, 'post_roles_id_permissions', 'organization')
    const out = await this.store.replaceGrants({
      role,
      version,
      grants: value.grants,
      reason: value.reason,
      key: ctx.key,
      requestHash: sha([
        'post_roles_id_permissions',
        role,
        version,
        value.grants.join(','),
        value.reason,
      ]),
      actor: actor.principal,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    return refused(out)
  }
}
