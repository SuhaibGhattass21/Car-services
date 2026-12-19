import { createHash } from 'node:crypto'
import type { Authorizer, Scope } from '../../identity/application/authorize'
import type { Receipt } from '../../identity/application/roles'
import type { Actor } from '../../identity/application/session'
import { Denied } from '../../identity/application/staff-login'
import { encodeCursor, type Page } from '../../identity/domain/paging'
import { taskListing, type Task, type TaskFilters } from '../domain/task'

/** What the caller's grants reach. Ownership is by the caller's staff record. */
export type TaskReach = { all: boolean; department: boolean; own: boolean; related: boolean }
export type TaskAction = 'claim' | 'submit' | 'route' | 'cancel' | 'reassign' | 'parallel'
export type TaskOutcome =
  | { outcome: 'done' | 'replay'; receipt: Receipt }
  | {
      outcome:
        | 'conflict'
        | 'not_found'
        | 'stale'
        | 'invalid_state'
        | 'taken'
        | 'not_eligible'
        | 'on_leave'
        | 'overloaded'
        | 'blocked'
        | 'invalid_result'
        | 'self_approval'
        | 'same_owner'
        | 'unknown_successor'
        | 'unrelated'
        | 'dependent'
        | 'already_linked'
    }
export type TaskWrite = {
  action: TaskAction
  id: string
  version?: number
  value: Record<string, unknown>
  key: string
  requestHash: string
  actor: string
  reach: TaskReach
  correlation: string
}
export interface Tasks {
  list(
    p: Page & { limit: number },
    f: TaskFilters,
    self: string,
    r: TaskReach,
  ): Promise<(Task & { mark: string })[]>
  find(id: string, self: string, r: TaskReach): Promise<Task | null>
  write(i: TaskWrite): Promise<TaskOutcome>
}
const REFUSALS: Record<string, [403 | 404 | 409 | 412 | 422, string, string]> = {
  conflict: [409, 'IDEMPOTENCY_CONFLICT', 'This request key was already used with different content'],
  not_found: [404, 'NOT_FOUND', 'Task not found'],
  stale: [412, 'STALE_VERSION', 'The task changed since you read it'],
  invalid_state: [409, 'INVALID_STATE', 'The task is not in a state that allows this'],
  taken: [409, 'TASK_TAKEN', 'Someone else already holds this task'],
  not_eligible: [403, 'NOT_ELIGIBLE', 'The employee cannot take this task: department, role or status'],
  on_leave: [422, 'STAFF_ON_LEAVE', 'The employee is on approved leave'],
  overloaded: [422, 'WORKLOAD_LIMIT', 'The employee already holds the most tasks allowed'],
  blocked: [422, 'BLOCKED_BY_PREREQUISITE', 'A prerequisite task is not approved yet'],
  invalid_result: [422, 'INVALID_RESULT', 'The result must be a submission you wrote'],
  self_approval: [422, 'SELF_APPROVAL', 'You cannot decide on your own work'],
  same_owner: [422, 'ALREADY_OWNER', 'That employee already holds the task'],
  unknown_successor: [422, 'UNKNOWN_SUCCESSOR', 'The other task does not exist or is finished'],
  unrelated: [422, 'UNRELATED_TASKS', 'The tasks do not belong to the same request or job'],
  dependent: [422, 'DEPENDENT_TASKS', 'One task depends on the other and cannot run in parallel'],
  already_linked: [409, 'ALREADY_LINKED', 'The tasks are already linked'],
}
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
    private readonly store: Tasks,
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
    if (!r.all && !r.department && !r.own && !r.related)
      throw new Denied(403, 'ROLE_DENIED', 'You are not allowed to do this')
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
    if (!t) throw new Denied(404, 'NOT_FOUND', 'Task not found')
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
    const [status, code, message] = REFUSALS[out.outcome]
    throw new Denied(status, code, message)
  }
}
