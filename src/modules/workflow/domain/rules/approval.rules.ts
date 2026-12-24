import type { Capacity } from '../enums/capacity.enum'
import { InvalidInput } from '../../../../shared/errors'
import { isUuid } from '../../../../shared/paging'

/** The records a vote may be cast on, and the table each lives in. Later modules add their own. */
export const APPROVAL_TARGETS: Record<string, string> = {
  task: 'task',
  leave_request: 'leave_request',
  policy: 'policy',
  template: 'template',
  service: 'service',
  job: 'job',
  adjustment: 'adjustment',
  settlement: 'settlement',
}
/** Actions that need the relevant manager and Super Admin. Other capacities may not vote on them. */
export const SENSITIVE_ACTIONS = [
  'refund',
  'financial_adjustment',
  'reopen',
  'signature_override',
  'reverse_settlement',
]
/** Proposed. How an active role code (before any "-" suffix) maps to the capacity its holder votes in. */
export const CAPACITY_BY_ROLE_CODE: Record<string, Capacity> = {
  manager: 'manager',
  sa: 'super',
  super_admin: 'super',
  super: 'super',
  technical: 'technical',
  finance: 'finance',
  ops: 'operations',
  operations: 'operations',
  qc: 'qc',
}
export type NewVote = {
  target_type: string
  target: string
  revision: number
  action: string
  decision: 'approve' | 'reject'
  reason?: string
}
export type Approval = {
  id: string
  version: number
  created_at: string
  updated_at: string
  target_type: string
  target: string
  revision: number
  action: string
  department: string
  voter: string
  capacity: Capacity
  decision: 'approve' | 'reject'
  reason?: string
  voted_at: string
}
export type ApprovalFilters = { department?: string; voter?: string }

export function voteOf(body: unknown): NewVote {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  if (
    Object.keys(b).some(
      (k) => !['target_type', 'target', 'revision', 'action', 'decision', 'reason'].includes(k),
    )
  )
    throw new InvalidInput()
  if (typeof b.target_type !== 'string' || !(b.target_type in APPROVAL_TARGETS)) throw new InvalidInput()
  if (typeof b.target !== 'string' || !isUuid(b.target)) throw new InvalidInput()
  if (
    typeof b.revision !== 'number' ||
    !Number.isInteger(b.revision) ||
    b.revision < 0 ||
    b.revision > 2147483647
  )
    throw new InvalidInput()
  if (typeof b.action !== 'string' || !/^[a-z][a-z0-9_]{1,39}$/.test(b.action)) throw new InvalidInput()
  if (b.decision !== 'approve' && b.decision !== 'reject') throw new InvalidInput()
  const v: NewVote = {
    target_type: b.target_type,
    target: b.target.toLowerCase(),
    revision: b.revision,
    action: b.action,
    decision: b.decision,
  }
  if (b.reason !== undefined) {
    if (typeof b.reason !== 'string' || b.reason.trim().length < 1 || b.reason.length > 500)
      throw new InvalidInput()
    v.reason = b.reason.trim()
  }
  // Turning something down is explained.
  if (v.decision === 'reject' && !v.reason) throw new InvalidInput()
  return v
}
export function approvalFiltersOf(q: Record<string, unknown>): ApprovalFilters {
  const f: ApprovalFilters = {}
  for (const k of ['department', 'voter'] as const) {
    if (q[k] === undefined) continue
    if (typeof q[k] !== 'string' || !isUuid(q[k] as string)) throw new InvalidInput()
    f[k] = (q[k] as string).toLowerCase()
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const approvalListing = (f: ApprovalFilters) =>
  'approvals:' + JSON.stringify([f.department, f.voter])
