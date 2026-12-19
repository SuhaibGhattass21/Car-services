import { InvalidInput } from '../../identity/domain/credentials'
import { isUuid } from '../../identity/domain/paging'

export const TASK_STATES = [
  'queued',
  'claimed',
  'submitted',
  'approved',
  'returned',
  'cancelled',
] as const
export type TaskState = (typeof TASK_STATES)[number]
export type Task = {
  id: string
  version: number
  created_at: string
  updated_at: string
  department: string
  role: string
  request?: string
  job?: string
  work?: string
  kind: string
  target_type: string
  target: string
  owner?: string
  claimed?: string
  due?: string
  finished?: string
  state: TaskState
}
export const TASK_FILTERS = ['department', 'role', 'request', 'job', 'work', 'owner', 'state'] as const
export type TaskFilters = Partial<Record<(typeof TASK_FILTERS)[number], string>>

/** Proposed. Not an approved policy: how many claimed tasks one person may hold at once. */
export const MAX_OPEN_TASKS = 10

const id = (v: unknown) => {
  if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
  return v.toLowerCase()
}
const only = (v: unknown, keys: string[]) => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new InvalidInput()
  const r = v as Record<string, unknown>
  if (Object.keys(r).some((k) => !keys.includes(k))) throw new InvalidInput()
  return r
}
const reason = (v: unknown) => {
  if (typeof v !== 'string') throw new InvalidInput()
  const t = v.trim()
  if (t.length < 1 || t.length > 500) throw new InvalidInput()
  return t
}
/** Operations that take no body accept nothing or an empty object. */
export function noBody(body: unknown) {
  if (body === undefined) return
  only(body, [])
}
export const resultOf = (b: unknown) => ({ result: id(only(b, ['result_id']).result_id) })
export const successorOf = (b: unknown) => ({ successor: id(only(b, ['successor']).successor) })
export const cancellationOf = (b: unknown) => ({ reason: reason(only(b, ['reason']).reason) })
export function reassignmentOf(b: unknown) {
  const r = only(b, ['staff', 'reason'])
  return { staff: id(r.staff), reason: reason(r.reason) }
}
export function decisionOf(b: unknown): { decision: 'approve' | 'return'; reason?: string } {
  const r = only(b, ['decision', 'reason'])
  if (r.decision !== 'approve' && r.decision !== 'return') throw new InvalidInput()
  // Sending work back needs a reason. An approval may carry one.
  if (r.decision === 'return' && r.reason === undefined) throw new InvalidInput()
  return r.reason === undefined
    ? { decision: r.decision }
    : { decision: r.decision, reason: reason(r.reason) }
}
export function taskFiltersOf(q: Record<string, unknown>): TaskFilters {
  const f: TaskFilters = {}
  for (const k of TASK_FILTERS) {
    const v = q[k]
    if (v === undefined) continue
    if (k === 'state') {
      if (!TASK_STATES.includes(v as TaskState)) throw new InvalidInput()
      f.state = v as string
    } else f[k] = id(v)
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const taskListing = (f: TaskFilters) => 'tasks:' + JSON.stringify(TASK_FILTERS.map((k) => f[k]))
