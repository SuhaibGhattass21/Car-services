import { createHash } from 'node:crypto'
import type { Department, NewDepartment } from '../domain/department'
import { encodeCursor, type Page } from '../../../shared/paging'
import { requireScope, type Authorizer } from '../../../shared/authorizer'
import type { Actor } from '../../../shared/actor'
import { Denied } from '../../../shared/errors'

export type Receipt = { id: string; version: number; state: string; correlation: string }
export interface Departments {
  list(p: Page & { limit: number }): Promise<(Department & { mark: string })[]>
  find(id: string): Promise<Department | null>
  create(i: {
    value: NewDepartment
    id: string
    key: string
    requestHash: string
    receipt: Receipt
    actor: string
    correlation: string
  }): Promise<{ outcome: 'created' | 'replay' | 'conflict' | 'duplicate'; receipt: Receipt }>
}
/** Department administration. Every operation needs an active grant with organization scope. */
export class DepartmentService {
  constructor(
    private readonly store: Departments,
    private readonly auth: Authorizer,
  ) {}
  async list(actor: Actor, page: Page) {
    await requireScope(this.auth, actor, 'get_departments', 'organization')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 })
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...d }) => d),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor('departments', page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    await requireScope(this.auth, actor, 'get_departments_id', 'organization')
    const d = await this.store.find(id)
    if (!d) throw new Denied(404, 'NOT_FOUND', 'Department not found')
    return d
  }
  async create(
    actor: Actor,
    value: NewDepartment,
    ctx: { key: string; id: string; correlation: string },
  ) {
    await requireScope(this.auth, actor, 'post_departments', 'organization')
    const out = await this.store.create({
      value,
      id: ctx.id,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(['post_departments', value.code, value.name_ar, value.name_en, value.active].join('\n'))
        .digest('hex'),
      receipt: {
        id: ctx.id,
        version: 1,
        state: value.active ? 'active' : 'inactive',
        correlation: ctx.correlation,
      },
      actor: actor.principal,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'conflict')
      throw new Denied(
        409,
        'IDEMPOTENCY_CONFLICT',
        'This request key was already used with different content',
      )
    if (out.outcome === 'duplicate')
      throw new Denied(409, 'DUPLICATE_CODE', 'A department with this code already exists')
    return out.receipt
  }
}
