import type { Receipt } from '../../../../shared/receipt'
import { type Page } from '../../../../shared/paging'
import { type Task, type TaskFilters } from '../../domain/rules/task.rules'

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
export interface TaskPort {
  list(
    p: Page & { limit: number },
    f: TaskFilters,
    self: string,
    r: TaskReach,
  ): Promise<(Task & { mark: string })[]>
  find(id: string, self: string, r: TaskReach): Promise<Task | null>
  write(i: TaskWrite): Promise<TaskOutcome>
}
