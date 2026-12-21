import { InvalidInput } from '../../../../shared/errors'
import { isInstant, isUuid } from '../../../../shared/paging'

export type NewDelegation = {
  department: string
  manager: string
  delegate: string
  starts: string
  ends: string
  reason: string
}
export type Delegation = NewDelegation & {
  id: string
  version: number
  created_at: string
  updated_at: string
}
export type DelegationFilters = { department?: string; manager?: string; delegate?: string }

export function delegationOf(body: unknown): NewDelegation {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new InvalidInput()
  const b = body as Record<string, unknown>
  const keys = ['department', 'manager', 'delegate', 'starts', 'ends', 'reason']
  if (Object.keys(b).some((k) => !keys.includes(k))) throw new InvalidInput()
  const id = (v: unknown) => {
    if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
    return v.toLowerCase()
  }
  const instant = (v: unknown) => {
    if (typeof v !== 'string' || !isInstant(v)) throw new InvalidInput()
    return new Date(v).toISOString()
  }
  const department = id(b.department),
    manager = id(b.manager),
    delegate = id(b.delegate)
  const starts = instant(b.starts),
    ends = instant(b.ends)
  const reason = typeof b.reason === 'string' ? b.reason.trim() : ''
  if (manager === delegate || ends <= starts || reason.length < 1 || reason.length > 500)
    throw new InvalidInput()
  return { department, manager, delegate, starts, ends, reason }
}
export function delegationFiltersOf(q: Record<string, unknown>): DelegationFilters {
  const f: DelegationFilters = {}
  for (const k of ['department', 'manager', 'delegate'] as const) {
    const v = q[k]
    if (v === undefined) continue
    if (typeof v !== 'string' || !isUuid(v)) throw new InvalidInput()
    f[k] = v.toLowerCase()
  }
  return f
}
/** Cursors are bound to the filters of the listing they came from. */
export const delegationListing = (f: DelegationFilters) =>
  'delegations:' + JSON.stringify([f.department, f.manager, f.delegate])
