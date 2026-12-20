import { RoleDenied } from '../../../../shared/errors'
import { TaskNotFound } from '../../domain/errors/workflow.errors'
import { taskRefusal } from '../../domain/errors/workflow.errors'
import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../../../shared/authorizer'
import type { Actor } from '../../../../shared/actor'
import { encodeCursor, type Page } from '../../../../shared/paging'
import { taskListing, type TaskFilters } from '../../domain/rules/task.rules'
import { TaskReach, TaskAction, TaskPort } from '../ports/task.port'
const OPERATIONS: Record<TaskAction, string> = {
  claim: 'post_tasks_id_claim',
  submit: 'post_tasks_id_submit',
  route: 'post_tasks_id_route',
  cancel: 'post_tasks_id_cancel',
  reassign: 'post_tasks_id_reassign',
  parallel: 'post_tasks_id_parallel',
}
/** Department queues: claiming, submitting and the manager's decisions. */
export class TaskService {
  constructor(
    private readonly store: TaskPort,
    private readonly auth: Authorizer,
  ) {}
  private async reach(actor: Actor, operation: string): Promise<TaskReach> {
    const scopes: Scope[] =
      actor.kind === 'customer' ? [] : await this.auth.scopes(actor.principal, operation)
    const r = {
      all: scopes.includes('organization'),
      department: scopes.includes('department'),
      // Own and assigned both mean work the caller holds.
      own: scopes.includes('own') || scopes.includes('assigned'),
      related: scopes.includes('related'),
    }
    if (!r.all && !r.department && !r.own && !r.related) throw new RoleDenied()
    return r
  }
  async list(actor: Actor, page: Page, filters: TaskFilters) {
    const r = await this.reach(actor, 'get_tasks')
    const rows = await this.store.list({ ...page, limit: page.limit + 1 }, filters, actor.principal, r)
    const items = rows.slice(0, page.limit),
      last = items.at(-1)
    return {
      items: items.map(({ mark, ...t }) => t),
      next_cursor:
        rows.length > items.length && last
          ? encodeCursor(taskListing(filters), page, last.mark, last.id)
          : undefined,
    }
  }
  async read(actor: Actor, id: string) {
    const r = await this.reach(actor, 'get_tasks_id')
    const t = await this.store.find(id, actor.principal, r)
    if (!t) throw new TaskNotFound()
    return t
  }
  async write(
    actor: Actor,
    action: TaskAction,
    id: string,
    version: number | undefined,
    value: Record<string, unknown>,
    ctx: { key: string; correlation: string },
  ) {
    const operation = OPERATIONS[action]
    const reach = await this.reach(actor, operation)
    const out = await this.store.write({
      action,
      id,
      version,
      value,
      key: ctx.key,
      requestHash: createHash('sha256')
        .update(
          [operation, actor.principal, id, String(version ?? ''), JSON.stringify(value)].join('\n'),
        )
        .digest('hex'),
      actor: actor.principal,
      reach,
      correlation: ctx.correlation,
    })
    if (out.outcome === 'done' || out.outcome === 'replay') return out.receipt
    throw taskRefusal(out.outcome)
  }
}
